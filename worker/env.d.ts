/** Worker bindings for Cloudflare Workers Static Assets + SQLite Durable Objects. */
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    ASSETS?: Fetcher;
    XIANGQI_ROOM?: DurableObjectNamespace;
  }
}
