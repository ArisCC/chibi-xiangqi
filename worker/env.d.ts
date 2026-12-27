/** D1 is optional in local previews; production provides the DB binding. */
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
  }
}
