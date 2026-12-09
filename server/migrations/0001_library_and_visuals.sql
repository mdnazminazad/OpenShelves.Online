CREATE TABLE `book_files` (
	`id` varchar(36) NOT NULL,
	`book_id` varchar(36) NOT NULL,
	`kind` enum('pdf','audio') NOT NULL,
	`label` varchar(120) NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`mime` varchar(100) NOT NULL,
	`bytes` int NOT NULL,
	`original_name` varchar(255),
	`position` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL,
	CONSTRAINT `book_files_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `book_links` (
	`id` varchar(36) NOT NULL,
	`book_id` varchar(36) NOT NULL,
	`kind` enum('buy','read','listen','other') NOT NULL DEFAULT 'other',
	`label` varchar(80) NOT NULL,
	`url` varchar(1000) NOT NULL,
	`position` int NOT NULL DEFAULT 0,
	CONSTRAINT `book_links_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `book_tags` (
	`book_id` varchar(36) NOT NULL,
	`tag_id` varchar(36) NOT NULL,
	CONSTRAINT `book_tags_book_id_tag_id_pk` PRIMARY KEY(`book_id`,`tag_id`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(60) NOT NULL,
	`value` json NOT NULL,
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` varchar(36) NOT NULL,
	`name` varchar(60) NOT NULL,
	`slug` varchar(80) NOT NULL,
	`created_at` datetime NOT NULL,
	CONSTRAINT `tags_id` PRIMARY KEY(`id`),
	CONSTRAINT `tags_name_uq` UNIQUE(`name`),
	CONSTRAINT `tags_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `visual_versions` (
	`id` varchar(36) NOT NULL,
	`state` enum('draft','published','scheduled') NOT NULL,
	`payload` json NOT NULL,
	`publish_at` datetime,
	`note` varchar(200),
	`created_by` varchar(36),
	`created_at` datetime NOT NULL,
	CONSTRAINT `visual_versions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `books` MODIFY COLUMN `status` enum('draft','published','archived','coming_soon') NOT NULL DEFAULT 'draft';--> statement-breakpoint
ALTER TABLE `authors` ADD `slug` varchar(180);--> statement-breakpoint
ALTER TABLE `books` ADD `short_description` varchar(300);--> statement-breakpoint
ALTER TABLE `books` ADD `publisher` varchar(160);--> statement-breakpoint
ALTER TABLE `books` ADD `reading_level` enum('beginner','intermediate','advanced');--> statement-breakpoint
ALTER TABLE `books` ADD `formats` json;--> statement-breakpoint
ALTER TABLE `books` ADD `price` decimal(8,2);--> statement-breakpoint
ALTER TABLE `books` ADD `currency` varchar(3) DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE `books` ADD `availability` enum('available','out_of_stock','preorder','coming_soon','unavailable') DEFAULT 'available' NOT NULL;--> statement-breakpoint
ALTER TABLE `books` ADD `meta_title` varchar(120);--> statement-breakpoint
ALTER TABLE `books` ADD `meta_description` varchar(320);--> statement-breakpoint
ALTER TABLE `books` ADD `view_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `books` ADD `featured_position` int;--> statement-breakpoint
ALTER TABLE `books` ADD `deleted_at` datetime;--> statement-breakpoint
ALTER TABLE `books` ADD `deleted_by` varchar(36);--> statement-breakpoint
ALTER TABLE `authors` ADD CONSTRAINT `authors_slug_uq` UNIQUE(`slug`);--> statement-breakpoint
ALTER TABLE `book_files` ADD CONSTRAINT `book_files_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `book_links` ADD CONSTRAINT `book_links_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `book_tags` ADD CONSTRAINT `book_tags_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `book_tags` ADD CONSTRAINT `book_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visual_versions` ADD CONSTRAINT `visual_versions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `book_files_book_idx` ON `book_files` (`book_id`);--> statement-breakpoint
CREATE INDEX `book_links_book_idx` ON `book_links` (`book_id`);--> statement-breakpoint
CREATE INDEX `book_tags_tag_idx` ON `book_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `visual_versions_state_idx` ON `visual_versions` (`state`,`publish_at`);--> statement-breakpoint
ALTER TABLE `books` ADD CONSTRAINT `books_deleted_by_users_id_fk` FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `books_deleted_idx` ON `books` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `books_views_idx` ON `books` (`view_count`);