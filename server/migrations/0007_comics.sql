CREATE TABLE `comic_credits` (
	`comic_id` varchar(36) NOT NULL,
	`creator_id` varchar(36) NOT NULL,
	`role` enum('writer','artist','penciler','inker','colorist','letterer','cover_artist') NOT NULL,
	`position` int NOT NULL DEFAULT 0,
	CONSTRAINT `comic_credits_comic_id_creator_id_role_pk` PRIMARY KEY(`comic_id`,`creator_id`,`role`)
);
--> statement-breakpoint
CREATE TABLE `comic_pages` (
	`id` varchar(36) NOT NULL,
	`comic_id` varchar(36) NOT NULL,
	`page_no` int NOT NULL,
	`thumb_key` varchar(255) NOT NULL,
	`std_key` varchar(255) NOT NULL,
	`zoom_key` varchar(255) NOT NULL,
	`width` int NOT NULL,
	`height` int NOT NULL,
	`spread` boolean NOT NULL DEFAULT false,
	`bytes` int NOT NULL DEFAULT 0,
	`original_name` varchar(255),
	`created_at` datetime NOT NULL,
	CONSTRAINT `comic_pages_id` PRIMARY KEY(`id`),
	CONSTRAINT `comic_pages_order_uq` UNIQUE(`comic_id`,`page_no`)
);
--> statement-breakpoint
CREATE TABLE `comic_reads` (
	`id` varchar(36) NOT NULL,
	`comic_id` varchar(36) NOT NULL,
	`viewer_key` varchar(64) NOT NULL,
	`max_page` int NOT NULL DEFAULT 0,
	`completed` boolean NOT NULL DEFAULT false,
	`started_at` datetime NOT NULL,
	`last_at` datetime NOT NULL,
	CONSTRAINT `comic_reads_id` PRIMARY KEY(`id`),
	CONSTRAINT `comic_reads_viewer_uq` UNIQUE(`comic_id`,`viewer_key`)
);
--> statement-breakpoint
CREATE TABLE `comic_series` (
	`id` varchar(36) NOT NULL,
	`name` varchar(200) NOT NULL,
	`slug` varchar(220) NOT NULL,
	`description` text,
	`created_at` datetime NOT NULL,
	CONSTRAINT `comic_series_id` PRIMARY KEY(`id`),
	CONSTRAINT `comic_series_name_uq` UNIQUE(`name`),
	CONSTRAINT `comic_series_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `comic_tags` (
	`comic_id` varchar(36) NOT NULL,
	`tag_id` varchar(36) NOT NULL,
	CONSTRAINT `comic_tags_comic_id_tag_id_pk` PRIMARY KEY(`comic_id`,`tag_id`)
);
--> statement-breakpoint
CREATE TABLE `comic_uploads` (
	`id` varchar(36) NOT NULL,
	`comic_id` varchar(36),
	`status` enum('queued','reading','building_pages','generating_cover','ready','failed') NOT NULL DEFAULT 'queued',
	`format` enum('pdf','cbz','cbr','zip') NOT NULL,
	`original_name` varchar(255) NOT NULL,
	`bytes` bigint NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`storage_key` varchar(255),
	`page_count` int,
	`pages_done` int NOT NULL DEFAULT 0,
	`result` json,
	`error` varchar(500),
	`attempts` int NOT NULL DEFAULT 0,
	`started_at` datetime(3),
	`finished_at` datetime(3),
	`created_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `comic_uploads_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `comics` (
	`id` varchar(36) NOT NULL,
	`title` varchar(255) NOT NULL,
	`slug` varchar(280) NOT NULL,
	`series_id` varchar(36),
	`issue_number` varchar(30),
	`issue_sort` decimal(10,2),
	`volume` varchar(30),
	`story_arc` varchar(200),
	`publisher` varchar(160),
	`published_year` int,
	`published_month` int,
	`genre` varchar(100),
	`language` varchar(40) NOT NULL DEFAULT 'English',
	`age_rating` varchar(40),
	`synopsis` text,
	`characters` json,
	`page_count` int NOT NULL DEFAULT 0,
	`cover_media_id` varchar(36),
	`status` enum('draft','published','archived') NOT NULL DEFAULT 'draft',
	`featured` boolean NOT NULL DEFAULT false,
	`reading_direction` enum('ltr','rtl') NOT NULL DEFAULT 'ltr',
	`reading_mode` enum('single','spread') NOT NULL DEFAULT 'single',
	`access` enum('public','registered','private') NOT NULL DEFAULT 'private',
	`watermark` boolean NOT NULL DEFAULT false,
	`allow_download` boolean NOT NULL DEFAULT false,
	`copyright_holder` varchar(200),
	`license_type` enum('owned','permission','public_domain','creative_commons','licensed','other'),
	`license_notes` text,
	`license_expires` datetime,
	`rights_confirmed` boolean NOT NULL DEFAULT false,
	`meta_title` varchar(120),
	`meta_description` varchar(320),
	`field_meta` json,
	`needs_review` json,
	`view_count` int NOT NULL DEFAULT 0,
	`deleted_at` datetime,
	`deleted_by` varchar(36),
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `comics_id` PRIMARY KEY(`id`),
	CONSTRAINT `comics_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `creators` (
	`id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`slug` varchar(180) NOT NULL,
	`bio` text,
	`created_at` datetime NOT NULL,
	CONSTRAINT `creators_id` PRIMARY KEY(`id`),
	CONSTRAINT `creators_name_uq` UNIQUE(`name`),
	CONSTRAINT `creators_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `reader_bookmarks` (
	`reader_id` varchar(36) NOT NULL,
	`comic_id` varchar(36) NOT NULL,
	`page` int NOT NULL,
	`created_at` datetime NOT NULL,
	CONSTRAINT `reader_bookmarks_reader_id_comic_id_page_pk` PRIMARY KEY(`reader_id`,`comic_id`,`page`)
);
--> statement-breakpoint
CREATE TABLE `reader_progress` (
	`reader_id` varchar(36) NOT NULL,
	`comic_id` varchar(36) NOT NULL,
	`page` int NOT NULL DEFAULT 1,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `reader_progress_reader_id_comic_id_pk` PRIMARY KEY(`reader_id`,`comic_id`)
);
--> statement-breakpoint
CREATE TABLE `reader_sessions` (
	`id` varchar(64) NOT NULL,
	`reader_id` varchar(36) NOT NULL,
	`csrf_token` varchar(64) NOT NULL,
	`ip` varchar(64),
	`user_agent` varchar(255),
	`created_at` datetime NOT NULL,
	`last_seen_at` datetime NOT NULL,
	`expires_at` datetime NOT NULL,
	CONSTRAINT `reader_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `readers` (
	`id` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` varchar(120) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`status` enum('active','disabled') NOT NULL DEFAULT 'active',
	`failed_logins` int NOT NULL DEFAULT 0,
	`locked_until` datetime,
	`last_login_at` datetime,
	`created_at` datetime NOT NULL,
	CONSTRAINT `readers_id` PRIMARY KEY(`id`),
	CONSTRAINT `readers_email_uq` UNIQUE(`email`)
);
--> statement-breakpoint
ALTER TABLE `comic_credits` ADD CONSTRAINT `comic_credits_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_credits` ADD CONSTRAINT `comic_credits_creator_id_creators_id_fk` FOREIGN KEY (`creator_id`) REFERENCES `creators`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_pages` ADD CONSTRAINT `comic_pages_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_reads` ADD CONSTRAINT `comic_reads_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_tags` ADD CONSTRAINT `comic_tags_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_tags` ADD CONSTRAINT `comic_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_uploads` ADD CONSTRAINT `comic_uploads_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comic_uploads` ADD CONSTRAINT `comic_uploads_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_series_id_comic_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `comic_series`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_cover_media_id_media_id_fk` FOREIGN KEY (`cover_media_id`) REFERENCES `media`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_deleted_by_users_id_fk` FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_bookmarks` ADD CONSTRAINT `reader_bookmarks_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_bookmarks` ADD CONSTRAINT `reader_bookmarks_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_progress` ADD CONSTRAINT `reader_progress_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_progress` ADD CONSTRAINT `reader_progress_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_sessions` ADD CONSTRAINT `reader_sessions_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `comic_credits_creator_idx` ON `comic_credits` (`creator_id`);--> statement-breakpoint
CREATE INDEX `comic_tags_tag_idx` ON `comic_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `comic_uploads_status_idx` ON `comic_uploads` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `comic_uploads_sha_idx` ON `comic_uploads` (`sha256`);--> statement-breakpoint
CREATE INDEX `comic_uploads_comic_idx` ON `comic_uploads` (`comic_id`);--> statement-breakpoint
CREATE INDEX `comics_status_idx` ON `comics` (`status`);--> statement-breakpoint
CREATE INDEX `comics_series_idx` ON `comics` (`series_id`,`issue_sort`);--> statement-breakpoint
CREATE INDEX `comics_deleted_idx` ON `comics` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `comics_created_idx` ON `comics` (`created_at`);--> statement-breakpoint
CREATE INDEX `comics_genre_idx` ON `comics` (`genre`);--> statement-breakpoint
CREATE INDEX `reader_sessions_reader_idx` ON `reader_sessions` (`reader_id`);--> statement-breakpoint
CREATE INDEX `reader_sessions_expires_idx` ON `reader_sessions` (`expires_at`);