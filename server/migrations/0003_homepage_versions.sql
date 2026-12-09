CREATE TABLE `homepage_versions` (
	`id` varchar(36) NOT NULL,
	`state` enum('draft','published','scheduled') NOT NULL,
	`payload` json NOT NULL,
	`publish_at` datetime(3),
	`note` varchar(200),
	`created_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `homepage_versions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `homepage_versions` ADD CONSTRAINT `homepage_versions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `homepage_versions_state_idx` ON `homepage_versions` (`state`,`publish_at`);