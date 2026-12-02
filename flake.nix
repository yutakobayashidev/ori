{
  description = "Intentional X reader";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  inputs.agent-skills-nix.url = "github:Kyure-A/agent-skills-nix";
  inputs.hallmark = {
    url = "github:Nutlope/hallmark";
    flake = false;
  };

  outputs = inputs@{ self, nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      mkTwitterLite = pkgs:
        pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
          pname = "twitter-lite";
          version = "0.0.0";
          src = self;

          pnpmDeps = pkgs.fetchPnpmDeps {
            inherit (finalAttrs) pname version src;
            pnpm = pkgs.pnpm_11;
            fetcherVersion = 4;
            hash = "sha256-57NtfEsmjRNZ7LJQoDtAsr419f6B9Fa1GF/fanNSyUQ=";
          };

          nativeBuildInputs = with pkgs; [
            makeWrapper
            nodejs_24
            pnpm_11
            pnpmConfigHook
          ];

          buildPhase = ''
            runHook preBuild
            pnpm build
            runHook postBuild
          '';

          installPhase = ''
            runHook preInstall
            mkdir -p $out/lib/twitter-lite
            cp -r .output/. $out/lib/twitter-lite/
            makeWrapper ${nixpkgs.lib.getExe pkgs.nodejs_24} $out/bin/twitter-lite \
              --add-flags "$out/lib/twitter-lite/server/index.mjs"
            makeWrapper ${nixpkgs.lib.getExe pkgs.nodejs_24} $out/bin/twitter-lite-backup \
              --add-flags "$out/lib/twitter-lite/server/tools/backup-database.js"
            runHook postInstall
          '';

          meta.mainProgram = "twitter-lite";
        });
    in {
      packages = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
          twitter-lite = mkTwitterLite pkgs;
          workspace-runtime = pkgs.callPackage ./runtime/package.nix { };
          xiaomi-s200 = pkgs.python3Packages.buildPythonApplication {
            pname = "ori-xiaomi-s200";
            version = "0.1.0";
            src = ./collectors/xiaomi-s200;
            pyproject = true;
            build-system = [ pkgs.python3Packages.setuptools ];
            dependencies = with pkgs.python3Packages; [ bleak cryptography ];
            checkPhase = ''
              python -m unittest discover -v
            '';
            pythonImportsCheck = [ "collector" ];
            meta.mainProgram = "ori-xiaomi-s200";
          };
        in {
          inherit twitter-lite workspace-runtime xiaomi-s200;
          default = twitter-lite;
        });

      devShells = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
          agentLib = inputs.agent-skills-nix.lib.agent-skills;
          sources.hallmark = {
            path = inputs.hallmark;
            subdir = "skills";
          };
          catalog = agentLib.discoverCatalog sources;
          allowlist = agentLib.allowlistFor {
            inherit catalog sources;
            enableAll = true;
          };
          selection = agentLib.selectSkills {
            inherit catalog allowlist sources;
            skills = { };
          };
          bundle = agentLib.mkBundle { inherit pkgs selection; };
          # pnpm comes from Corepack, at the version package.json pins.
          corepackShims = pkgs.runCommand "corepack-shims" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
            mkdir -p $out/bin
            corepack enable --install-directory $out/bin
          '';
          localTargets = builtins.mapAttrs (_: target:
            target // {
              enable = true;
            }) agentLib.defaultLocalTargets;
        in {
          default = pkgs.mkShell {
            packages = with pkgs; [ nodejs_24 corepackShims chromium elixir openssl ];
            shellHook = agentLib.mkShellHook {
              inherit pkgs bundle;
              targets = localTargets;
            };
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
            PLAYWRIGHT_CHROMIUM_EXECUTABLE =
              "${pkgs.chromium}/bin/chromium";
          };
        });

      nixosModules.default = { config, lib, pkgs, ... }:
        let cfg = config.services.twitter-lite;
        in {
          imports = [
            (lib.mkRemovedOptionModule [ "services" "twitter-lite" "mastodonOrigins" ]
              "Mastodon reading was removed; use Noren instead.")
          ];

          options.services.twitter-lite = {
            enable = lib.mkEnableOption "Personal Workspace";

            package = lib.mkOption {
              type = lib.types.package;
              default = mkTwitterLite pkgs;
              defaultText = lib.literalExpression "twitter-lite.packages.\${pkgs.system}.default";
              description = "Personal Workspace package to run.";
            };

            relayBaseUrl = lib.mkOption {
              type = lib.types.nonEmptyStr;
              example = "http://127.0.0.1:6900";
              description = "Base URL of the Twitter relay used by Research.";
            };

            publicOrigin = lib.mkOption {
              type = lib.types.nonEmptyStr;
              example = "https://home.example-tailnet.ts.net";
              description = "Exact Tailscale Serve HTTPS origin, without a trailing slash.";
            };

            allowedLogin = lib.mkOption {
              type = lib.types.nonEmptyStr;
              description = "Tailscale login allowed to access this personal workspace.";
            };

            credentialKeyFile = lib.mkOption {
              type = lib.types.nullOr lib.types.str;
              default = null;
              example = "/var/lib/secrets/twitter-lite-key";
              description = "Runtime file containing the base64-encoded 32-byte key that encrypts MCP Events signing secrets. Required for MCP Events subscriptions. Never put this key in the Nix store.";
            };

            mcpWebhookTailnetDestinations = lib.mkOption {
              type = lib.types.attrsOf (lib.types.listOf lib.types.nonEmptyStr);
              default = { };
              example = { "https://receiver.example.ts.net" = [ "100.100.10.20" ]; };
              description = "Exact HTTPS origins of trusted MCP Events receivers on the tailnet, each with its allowed Tailscale IP addresses.";
            };

            museLink = {
              url = lib.mkOption {
                type = lib.types.nullOr lib.types.nonEmptyStr;
                default = null;
                example = "http://127.0.0.1:8788/v1/messages";
                description = "muse-link endpoint that receives user-origin activity events. Muse delivery is on when this and tokenFile are set.";
              };

              tokenFile = lib.mkOption {
                type = lib.types.nullOr lib.types.str;
                default = null;
                example = "/var/lib/secrets/muse-link-token";
                description = "Runtime file containing the muse-link bearer token. Never put this token in the Nix store.";
              };

              promptFile = lib.mkOption {
                type = lib.types.nullOr lib.types.path;
                default = null;
                description = "File with the prompt placed before each event sent to Muse. The built-in prompt is used when unset.";
              };
            };

            port = lib.mkOption {
              type = lib.types.port;
              default = 3000;
              description = "Port on which Personal Workspace listens.";
            };
          };

          config = lib.mkIf cfg.enable {
            systemd.services.twitter-lite = {
              description = "Personal Workspace";
              after = [ "network.target" ];
              wantedBy = [ "multi-user.target" ];
              environment = {
                HOST = "127.0.0.1";
                PORT = toString cfg.port;
                TWITTER_RELAY_BASE_URL = cfg.relayBaseUrl;
                TWITTER_LITE_ORIGIN = cfg.publicOrigin;
                TWITTER_LITE_ALLOWED_LOGIN = cfg.allowedLogin;
                TWITTER_LITE_DB_PATH = "/var/lib/twitter-lite/workspace.sqlite";
              } // lib.optionalAttrs (cfg.credentialKeyFile != null) {
                TWITTER_LITE_CREDENTIAL_KEY_FILE = "%d/credential-key";
              } // lib.optionalAttrs (cfg.mcpWebhookTailnetDestinations != { }) {
                WORKSPACE_MCP_WEBHOOK_TAILNET_DESTINATIONS =
                  builtins.toJSON cfg.mcpWebhookTailnetDestinations;
              } // lib.optionalAttrs (cfg.museLink.url != null) {
                WORKSPACE_MUSE_LINK_URL = cfg.museLink.url;
              } // lib.optionalAttrs (cfg.museLink.tokenFile != null) {
                WORKSPACE_MUSE_LINK_TOKEN_FILE = "%d/muse-link-token";
              } // lib.optionalAttrs (cfg.museLink.promptFile != null) {
                WORKSPACE_MUSE_LINK_PROMPT_FILE = toString cfg.museLink.promptFile;
              };
              serviceConfig = {
                DynamicUser = true;
                StateDirectory = "twitter-lite";
                StateDirectoryMode = "0700";
                UMask = "0077";
                LoadCredential =
                  lib.optional (cfg.credentialKeyFile != null)
                    "credential-key:${cfg.credentialKeyFile}"
                  ++ lib.optional (cfg.museLink.tokenFile != null)
                    "muse-link-token:${cfg.museLink.tokenFile}";
                ExecStart = lib.getExe cfg.package;
                Restart = "on-failure";
              };
            };
          };
        };
    };
}
