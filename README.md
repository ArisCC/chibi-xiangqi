# 小小棋營｜Q 版擬人化中國象棋

以 vinext / Sites 執行的完整 playable Xiangqi：首頁直接進入 9×10、32 子正式棋盤，可選「單機對戰」或 owner-only「連線對戰」。七種棋種共用純 domain engine；14 類正式 chibi atlas 由 generated optical registry、semantic foot anchors 與 manifest facing contract 渲染。角色／方向 review 保留為次要工具。

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Product Shape

- `app/domain/xiangqiEngine.js`: authoritative standard rules, serializable actions, check/checkmate/stalemate/draw.
- `app/domain/xiangqiAi.js`: deterministic bounded alpha-beta/minimax.
- `app/components/XiangqiGame.tsx`: single-player, online room UI, legal-target controls and animation lifecycle.
- `app/onlineRoom/`: versioned polling room service, reconnect auth, D1 store and full-engine adapter.
- `.openai/hosting.json`: existing project plus D1 logical binding `DB`; apply all ordered migrations in `drizzle/` before production room use.
- `character-assets/manifests/`, `character-assets/anchors/`, `character-assets/size-profiles/`: 14-role formal roster contract.
- `app/domain/directionRenderContract.js`: one `AnimationCommand.from/to` direction resolver; horizontal mirror is anchor-centered and rear effects oppose the target.

Local Vinext without D1 uses a module-local MemoryRoomStore solely for two-tab QA. Hosted production uses D1 and remains owner-only; external opponents require a later access-policy decision.

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from
`oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm run test:commander-game`: verify red-palace, commander capture, black-pawn defeat, forged/stale rejection
- `npm run test:commander-assets`: verify formal commander atlas, semantic foot anchors, and generated optical registry
- `npm run test:direction-render`: verify manifest-driven facing, anchor-centered mirror, vertical representation, and opposite rear vector
- `npm run check:direction-render`: fail-closed predeploy gate for every formal character manifest
- `XiangqiGameShell` / `XiangqiBoardRenderer`: integration seam for the complete 32-piece game, single-player AI, and owner-only room modes
- `npm run test:online-room`: verify two-client create/join/sync/stale/side/reconnect/rematch behavior
- `npm run test:xiangqi`: verify all seven piece rules, check/flying-generals/self-check, forged/stale actions and bounded AI
- `npm run test:full-roster-assets`: verify 14/14 identity manifests, anchors, optical registry and accepted PNG hashes
- `app/onlineRoom/README.md`: authoritative polling room protocol, D1 schema, reconnect token, and engine adapter seam
- `npm run check:character-optical-sizes`: verify the generated roster scale registry and public projection
- `npm test`: build the starter and verify its rendered loading skeleton
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)

### 型別檢查

執行 `npm run typecheck` 檢查整個專案。`worker/runtime.d.ts` 由既有 Wrangler 根據建置產生的 Worker 設定生成；更新 Worker 相容日期或 flags 後，先 `npm run build`，再 `npm run types:worker`。`worker/env.d.ts` 宣告本地預覽可省略、正式環境提供的 `DB` 型別。上述指令不會部署或連線正式資料庫。
