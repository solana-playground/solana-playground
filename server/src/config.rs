use std::str::FromStr;

use anyhow::Result;
use dotenv::dotenv;
use solpg_server::SandboxLimits;

/// Server configuration
#[derive(Debug)]
pub struct Config {
    /// Client URLs to allow requests from
    pub client_urls: Vec<String>,
    /// Port to listen from
    pub port: u16,
    /// Request payload size limit in bytes
    pub payload_limit: usize,
    /// Whether logs should be verbose
    pub verbose: bool,
    /// Database URI
    pub db_uri: String,
    /// Database name
    pub db_name: String,
    /// Maximum amount of concurrent builds
    pub build_concurrency: usize,
    /// Unstable build configuration
    pub unstable_build: BuildConfig,
    /// Unstable build configuration
    pub unstable_deploy: DeployConfig,
    /// Unstable bundle configuration
    pub unstable_bundle: BundleConfig,
}

impl Config {
    /// Create [`Config`] from the environment variables.
    ///
    /// `.env` file is supported.
    pub fn from_env() -> Result<Config> {
        dotenv().ok();

        Ok(Config {
            client_urls: get_env_multiple_string(
                "CLIENT_URLS",
                "http://localhost,https://beta.solpg.io",
            ),
            port: get_env("PORT", 8080u16),
            payload_limit: get_env("PAYLOAD_LIMIT", 1024usize * 1024),
            verbose: get_env("VERBOSE", false),
            db_uri: get_env("DB_URI", "mongodb://localhost:27017"),
            db_name: get_env("DB_NAME", "solpg"),
            build_concurrency: get_env("BUILD_CONCURRENCY", 16usize),
            unstable_build: BuildConfig {
                limits: SandboxedRouteLimits {
                    route: RouteLimits {
                        concurrency: get_env("UNSTABLE_BUILD_LIMITS_ROUTE_CONCURRENCY", 16usize),
                        response_size: get_env(
                            "UNSTABLE_BUILD_LIMITS_ROUTE_RESPONSE_SIZE",
                            1024usize * 1024, // 1 MiB
                        ),
                    },
                    sandbox: SandboxLimits {
                        timeout: Some(get_env("UNSTABLE_BUILD_LIMITS_SANDBOX_TIMEOUT", 30u64)),
                        cpu: Some(get_env("UNSTABLE_BUILD_LIMITS_SANDBOX_CPU", 1usize)),
                        memory: Some(get_env(
                            "UNSTABLE_BUILD_LIMITS_SANDBOX_MEMORY",
                            2usize * 1024 * 1024 * 1024, // 2 GiB
                        )),
                        swap: get_env_raw("UNSTABLE_BUILD_LIMITS_SANDBOX_SWAP")
                            .map(|v| v.parse())
                            .transpose()?,
                        process: Some(get_env("UNSTABLE_BUILD_LIMITS_SANDBOX_PROCESS", 64usize)),
                        storage: get_env_raw("UNSTABLE_BUILD_LIMITS_SANDBOX_STORAGE")
                            .map(|v| v.parse())
                            .transpose()?,
                        ..Default::default()
                    },
                },
            },
            unstable_deploy: DeployConfig {
                limits: DeployLimits {
                    route: RouteLimits {
                        concurrency: get_env("UNSTABLE_DEPLOY_LIMITS_ROUTE_CONCURRENCY", 64usize),
                        response_size: get_env(
                            "UNSTABLE_DEPLOY_LIMITS_ROUTE_RESPONSE_SIZE",
                            8usize * 1024 * 1024, // 8 MiB
                        ),
                    },
                },
            },
            unstable_bundle: BundleConfig {
                // TODO: Re-evaulate defaults before stabilization
                limits: SandboxedRouteLimits {
                    route: RouteLimits {
                        concurrency: get_env("UNSTABLE_BUNDLE_LIMITS_ROUTE_CONCURRENCY", 4usize),
                        response_size: get_env(
                            "UNSTABLE_BUNDLE_LIMITS_ROUTE_RESPONSE_SIZE",
                            64usize * 1024 * 1024, // 64 MiB
                        ),
                    },
                    sandbox: SandboxLimits {
                        timeout: Some(get_env("UNSTABLE_BUNDLE_LIMITS_SANDBOX_TIMEOUT", 120u64)),
                        // Diminishing returns after 4
                        cpu: Some(get_env("UNSTABLE_BUNDLE_LIMITS_SANDBOX_CPU", 4usize)),
                        memory: Some(get_env(
                            "UNSTABLE_BUNDLE_LIMITS_SANDBOX_MEMORY",
                            4usize * 1024 * 1024 * 1024, // 4 GiB (also affects speed)
                        )),
                        swap: get_env_raw("UNSTABLE_BUNDLE_LIMITS_SANDBOX_SWAP")
                            .map(|v| v.parse())
                            .transpose()?,
                        process: Some(get_env("UNSTABLE_BUNDLE_LIMITS_SANDBOX_PROCESS", 64usize)),
                        storage: get_env_raw("UNSTABLE_BUNDLE_LIMITS_SANDBOX_STORAGE")
                            .map(|v| v.parse())
                            .transpose()?,
                        // For reference, the legacy template uses ~54MiB
                        download: Some(get_env(
                            "UNSTABLE_BUNDLE_LIMITS_SANDBOX_DOWNLOAD",
                            128usize * 1024 * 1024, // 128 MiB
                        )),
                        // For reference, the legacy template uses ~1MiB
                        upload: Some(get_env(
                            "UNSTABLE_BUNDLE_LIMITS_SANDBOX_UPLOAD",
                            4usize * 1024 * 1024, // 4 MiB
                        )),
                    },
                },
                allowed_domains: get_env_multiple_string(
                    "UNSTABLE_BUNDLE_ALLOWED_DOMAINS",
                    "registry.npmjs.org,registry.yarnpkg.com,github.com,codeload.github.com",
                ),
            },
        })
    }
}

/// Build route configuration
#[derive(Debug)]
pub struct BuildConfig {
    /// Build limits
    pub limits: SandboxedRouteLimits,
}

/// Deploy route configuration
#[derive(Debug)]
pub struct DeployConfig {
    /// Deploy limits
    pub limits: DeployLimits,
}

/// Bundle route configuration
#[derive(Debug)]
pub struct BundleConfig {
    /// Bundle limits
    pub limits: SandboxedRouteLimits,
    /// Allowed domains during the bundle process (package installation)
    pub allowed_domains: Vec<String>,
}

/// General limits
#[derive(Debug)]
pub struct SandboxedRouteLimits {
    /// Route-based limits
    pub route: RouteLimits,
    /// Sandbox-only limits
    pub sandbox: SandboxLimits,
}

/// Route-based limits
#[derive(Debug)]
pub struct RouteLimits {
    // Maximum amount of concurrent requests
    pub concurrency: usize,
    // Maximum amount of response size in bytes (uncompressed)
    pub response_size: usize,
}

/// Deploy limits
#[derive(Debug)]
pub struct DeployLimits {
    /// Route-based limits
    pub route: RouteLimits,
}

/// Get and parse multiple string values separated by `,` or return the given `default`.
fn get_env_multiple_string(key: &str, default: &str) -> Vec<String> {
    get_env::<String>(key, default)
        .split(',')
        .map(str::trim)
        .map(ToOwned::to_owned)
        .collect()
}

/// Get and parse the environment variable or return the given `default`.
fn get_env<T: FromStr>(key: &str, default: impl Into<T>) -> T {
    get_env_raw(key)
        .and_then(|s| s.parse().ok())
        .unwrap_or(default.into())
}

/// Get the raw string environment variable.
///
/// All environment variables are prefixed with `PG_` in order to prevent clashes.
fn get_env_raw(key: &str) -> Option<String> {
    dotenv::var(format!("PG_{key}")).ok()
}
