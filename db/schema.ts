import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const onlineRooms = sqliteTable(
  "online_rooms",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    status: text("status").notNull(),
    gameId: text("game_id").notNull(),
    currentTurn: text("current_turn").notNull(),
    version: integer("version").notNull().default(0),
    stateJson: text("state_json").notNull(),
    rematchRed: integer("rematch_red", { mode: "boolean" }).notNull().default(false),
    rematchBlack: integer("rematch_black", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("online_rooms_code_unique").on(table.code)],
);

export const onlineRoomPlayers = sqliteTable(
  "online_room_players",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id").notNull(),
    side: text("side").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("online_room_players_room_side_unique").on(table.roomId, table.side),
    index("online_room_players_room_index").on(table.roomId),
    uniqueIndex("online_room_players_token_hash_unique").on(table.tokenHash),
  ],
);

export const onlineRoomActions = sqliteTable(
  "online_room_actions",
  {
    eventId: text("event_id").primaryKey(),
    roomId: text("room_id").notNull(),
    gameId: text("game_id").notNull(),
    version: integer("version").notNull(),
    actionId: text("action_id").notNull(),
    side: text("side").notNull(),
    eventType: text("event_type").notNull(),
    actionJson: text("action_json").notNull(),
    stateJson: text("state_json").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("online_room_actions_room_version_unique").on(table.roomId, table.version),
    uniqueIndex("online_room_actions_room_action_unique").on(table.roomId, table.actionId),
    index("online_room_actions_room_version_index").on(table.roomId, table.version),
  ],
);
