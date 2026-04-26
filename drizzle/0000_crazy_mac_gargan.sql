CREATE TABLE `battles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`left_id` text NOT NULL,
	`right_id` text NOT NULL,
	`winner_id` text,
	`shown_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`decided_at` integer,
	`left_elo_before` real,
	`right_elo_before` real,
	`k_factor` real,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`left_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`right_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`winner_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `battles_user_idx` ON `battles` (`user_id`);--> statement-breakpoint
CREATE INDEX `battles_decided_idx` ON `battles` (`decided_at`);--> statement-breakpoint
CREATE TABLE `contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`spirit_id` text NOT NULL,
	`field` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`spirit_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contributions_spirit_idx` ON `contributions` (`spirit_id`);--> statement-breakpoint
CREATE INDEX `contributions_status_idx` ON `contributions` (`status`);--> statement-breakpoint
CREATE TABLE `ratings` (
	`spirit_id` text PRIMARY KEY NOT NULL,
	`elo` real DEFAULT 1500 NOT NULL,
	`n_battles` integer DEFAULT 0 NOT NULL,
	`last_battle_at` integer,
	FOREIGN KEY (`spirit_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `spirit_aliases` (
	`id` text PRIMARY KEY NOT NULL,
	`spirit_id` text NOT NULL,
	`alt_upc` text,
	`alt_name` text,
	FOREIGN KEY (`spirit_id`) REFERENCES `spirits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `spirit_aliases_spirit_idx` ON `spirit_aliases` (`spirit_id`);--> statement-breakpoint
CREATE INDEX `spirit_aliases_alt_upc_idx` ON `spirit_aliases` (`alt_upc`);--> statement-breakpoint
CREATE TABLE `spirits` (
	`id` text PRIMARY KEY NOT NULL,
	`upc` text,
	`name` text NOT NULL,
	`brand` text,
	`distillery` text,
	`category` text,
	`subcategory` text,
	`abv` real,
	`country` text,
	`region` text,
	`age_years` real,
	`image_url` text,
	`source` text,
	`source_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `spirits_upc_idx` ON `spirits` (`upc`);--> statement-breakpoint
CREATE INDEX `spirits_category_idx` ON `spirits` (`category`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'device' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
