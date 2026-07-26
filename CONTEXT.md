# 小小棋營：完整 Q 版擬人化中國象棋

這個 context 定義目前已整合的完整產品：標準 9×10、32 子、七種棋種的純規則引擎，單機 bounded AI、owner-only polling room，以及 14 類正式 Q 版角色。所有 UI、AI、線上房間與舊 prototype adapter 都只呼叫 `app/domain/xiangqiEngine.js` 的 serializable `Position → legal Actions → apply Action → AnimationCommand` public seam。

## 局面與回合

**Position**：棋盤上所有棋子與目前輪到哪一方的完整局面。

**Piece**：佔據一個棋盤交叉點、隸屬一方並具有棋種身份的棋子。

**Side**：棋子的陣營；本 context 使用紅方與黑方。

**Turn**：目前可執行行動的陣營；一個行動完成後交給另一方。

**Screen**：攻擊者與目標之間、在單一步驟中暫時充當炮架的普通棋子；它不是棋種，也不會因為被當作 Screen 而離開原位。

## 行動與動作

**Action**：一個可被局面接受的純資料行動，包含執行者、起點、終點與行動類型。

**MoveAction**：炮沿同行或同列、穿過沒有棋子的路徑，移到空交叉點的一般移動。

**CaptureAction**：炮沿同行或同列，以恰好一枚 Screen 越過並吃掉敵方目標的行動。

**AnimationCommand**：局面接受 Action 後產生的純資料動作命令；它描述一般移動或火箭炮吃子及其 actor、端點、Screen、目標與方向。

**Direction**：從 actor 起點指向終點的正交軸與方向；它同時是規則結果與動作呈現的共同語言。

## 紅帥三角色實戰垂直切片

**CommanderAction**：紅帥或黑卒在當前 Position 中被 domain 接受的一格正交 move 或 capture；UI 不自行重算九宮、卒步法或己方棋子限制。

**CommanderAnimationCommand**：`applyAction` 在 commit transition 前產生的純資料命令；renderer 依 actor、target、direction 與 targetType 選擇 action atlas 的 idle／walk／attack／defeat row，並在動畫完成時一次套用 Position。

**RedPalace**：紅帥可落點固定為 `x=3..5`、`y=7..9`；只允許一格正交移動或吃相鄰敵子，不允許離宮或吃己方棋子。

**CommanderFootContact**：正式紅帥 action atlas 的 16 幀皆由 `character-assets/anchors/red-commander-actions-v4.json` 提供 `foot-contact` semantic anchor，renderer 使用 generated optical registry 的單一角色 scale 對齊交叉點；禁止 CSS translate、逐幀手調或角色特例縮放。

**CommanderScenarios**：首頁預設的紅帥實戰頁共用同一棋盤與 renderer，提供三角色相鄰待機、紅帥移動、紅帥吃黑卒、黑卒吃紅帥四個可重設情境；commit 後 actor 回 clean idle、target 移除且不保留 persistent VFX。

## 全角色方向與遊戲 UI 整合契約

**DirectionRenderContract**：`app/domain/directionRenderContract.js` 是唯一由 `AnimationCommand.from/to` 與 manifest `orientationContract` 推導 facing、anchor-centered mirror、垂直表示、rotation 與 opposite rear vector 的純 resolver；renderer 不讀 endpoint-specific boolean。

**OrientationManifestGate**：每個正式角色 manifest 必須宣告 action／walk 的 `nativeFacing`、`horizontalMirror`、`verticalRepresentation` 與 `rearEffectVector`；`npm run check:direction-render` 會以四正交方向矩陣 fail closed。

**GameShellIntegration**：`XiangqiGameShell`／`XiangqiBoardRenderer` 是完整規則、AI、連線 lane 共用的 UI seam；domain 只傳 serializable pieces/actions/AnimationCommand，shell 管 mode selector、status、room panel 與 9×10 board surface。

**FullGameRules**：engine 覆蓋將／帥、士／仕、象／相、馬、車、砲／炮、卒／兵的阻擋、馬腿、象眼、河界、九宮、炮架、將軍、飛將、自我將軍拒絕、將死、困斃與 deterministic draw policy。Action 帶 `positionKey`、`ply`，因此 forged/stale action 在 apply seam fail closed。

**DirectionInvariant**：角色 atlas 必須在 manifest 宣告 native facing、true directional rows 或誠實 fallback、`anchor-centered` mirror、foot-contact anchor 與 opposite rear vector。所有 exposed move／attack／defeat renderer 只由 `AnimationCommand.from/to` 呼叫 `resolveDirectionRender`；不得在 scenario、CSS 或 endpoint 另存 mirror boolean。未有真實垂直 attack art 的炮以明確 front-facing fallback 呈現，不能顯示背向攻擊。

**RosterRuntime**：`app/components/rosterRuntime.ts` 從 14 份 formal manifest、generated optical registry 與 action atlas 建立 runtime identity；每角色每 action frame 使用同一角色 scale 與 semantic anchor。target 在 hit/commit 前保留，commit 只移除 target，actor 回 clean idle，無 persistent VFX。

**ComputerMode**：`computer` 模式固定紅方玩家、黑方 deterministic bounded alpha-beta AI（簡單／普通）；AI 只取 engine legal Action 並以非阻塞 timer 回應。

**HotseatMode**：`hotseat` 模式由同一裝置上的紅黑雙方輪流操作，完全共用 engine legal Action／apply／AnimationCommand；不啟動 AI，終局以「紅方勝／黑方勝」共享裝置視角呈現。

**OnlineRoom**：`online` 模式使用 `app/onlineRoom/engineAdapter.js` 的 full-engine adapter；D1 使用 `.openai/hosting.json` 的 `DB` binding 與 `drizzle/` migrations。第二位玩家加入後，房間先進入 `rolling`：兩個 reconnect identity 必須各自呼叫一次 server-authoritative 擲骰 endpoint，雙方都擲完且不同點才將高點玩家原子性指派為紅方；平手會開下一輪並要求雙方各自再按一次。前端使用 lazy-loaded Three.js 圓角六面骰、光照與陰影，按下後三軸翻滾／拋跳，且在動畫落定前不揭露 server result。後續 rematch 必須紅黑雙方同意，reset transaction 同時交換兩個 player side，新的紅方先手。邀請 URL 只允許 `room` code，reconnect credential 只由 request header 傳輸並保存在各分頁 `sessionStorage`，server 仍只保存 token hash。snapshot controller 拒絕版本倒退／重播，單一 unseen move保留 target 至動畫 commit。Vinext local 沒有 D1 時只用 module-local MemoryRoomStore 供隔離 browser context QA；production 仍只走 D1。Sites access 維持 owner-only。

**PredeployGate**：`npm run validate:character-assets` 會跑完整 14/14 roster validator、optical registry check、direction matrix gate；`npm run test:direction-render` 另外 table-drive walk/action 四正交方向，防止新增角色把 backward-facing attack 帶回 production。
