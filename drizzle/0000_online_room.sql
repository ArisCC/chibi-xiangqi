CREATE TABLE `online_rooms` (
  `id` text PRIMARY KEY NOT NULL,
  `code` text NOT NULL,
  `status` text NOT NULL,
  `game_id` text NOT NULL,
  `current_turn` text NOT NULL,
  `version` integer DEFAULT 0 NOT NULL,
  `state_json` text NOT NULL,
  `rematch_red` integer DEFAULT 0 NOT NULL,
  `rematch_black` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `online_rooms_code_unique` ON `online_rooms` (`code`);
--> statement-breakpoint
CREATE TABLE `online_room_players` (
  `id` text PRIMARY KEY NOT NULL,
  `room_id` text NOT NULL,
  `side` text NOT NULL,
  `token_hash` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `online_room_players_room_side_unique` ON `online_room_players` (`room_id`,`side`);
--> statement-breakpoint
CREATE INDEX `online_room_players_room_index` ON `online_room_players` (`room_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `online_room_players_token_hash_unique` ON `online_room_players` (`token_hash`);
--> statement-breakpoint
CREATE TABLE `online_room_actions` (
  `event_id` text PRIMARY KEY NOT NULL,
  `room_id` text NOT NULL,
  `game_id` text NOT NULL,
  `version` integer NOT NULL,
  `action_id` text NOT NULL,
  `side` text NOT NULL,
  `event_type` text NOT NULL,
  `action_json` text NOT NULL,
  `state_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `online_room_actions_room_version_unique` ON `online_room_actions` (`room_id`,`version`);
--> statement-breakpoint
CREATE UNIQUE INDEX `online_room_actions_room_action_unique` ON `online_room_actions` (`room_id`,`action_id`);
--> statement-breakpoint
CREATE INDEX `online_room_actions_room_version_index` ON `online_room_actions` (`room_id`,`version`);
