CREATE TABLE `collections` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(180) NOT NULL,
	`title` varchar(160) NOT NULL,
	`intro` text,
	`status` enum('draft','published','hidden') NOT NULL DEFAULT 'draft',
	`owner_reader_id` varchar(36),
	`created_by` varchar(36),
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `collections_id` PRIMARY KEY(`id`),
	CONSTRAINT `collections_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `collection_items` (
	`id` varchar(36) NOT NULL,
	`collection_id` varchar(36) NOT NULL,
	`book_id` varchar(36),
	`comic_id` varchar(36),
	`note` varchar(300),
	`position` int NOT NULL DEFAULT 0,
	CONSTRAINT `collection_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `collection_items_book_uq` UNIQUE(`collection_id`,`book_id`),
	CONSTRAINT `collection_items_comic_uq` UNIQUE(`collection_id`,`comic_id`)
);
--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` varchar(36) NOT NULL,
	`book_id` varchar(36),
	`comic_id` varchar(36),
	`reader_id` varchar(36) NOT NULL,
	`rating` int NOT NULL,
	`title` varchar(120),
	`body` text,
	`status` enum('published','hidden') NOT NULL DEFAULT 'published',
	`reports` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `reviews_id` PRIMARY KEY(`id`),
	CONSTRAINT `reviews_reader_book_uq` UNIQUE(`reader_id`,`book_id`),
	CONSTRAINT `reviews_reader_comic_uq` UNIQUE(`reader_id`,`comic_id`)
);
--> statement-breakpoint
CREATE TABLE `waitlist` (
	`id` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`kind` enum('book','series','newsletter') NOT NULL,
	`scope_key` varchar(40) NOT NULL,
	`book_id` varchar(36),
	`series_id` varchar(36),
	`token` varchar(64) NOT NULL,
	`notified_at` datetime,
	`created_at` datetime NOT NULL,
	CONSTRAINT `waitlist_id` PRIMARY KEY(`id`),
	CONSTRAINT `waitlist_email_scope_uq` UNIQUE(`email`,`scope_key`),
	CONSTRAINT `waitlist_token_uq` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `search_queries` (
	`id` varchar(36) NOT NULL,
	`scope` enum('books','comics') NOT NULL,
	`query` varchar(160) NOT NULL,
	`results` int NOT NULL,
	`created_at` datetime NOT NULL,
	CONSTRAINT `search_queries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `daily_views` (
	`day` varchar(10) NOT NULL,
	`kind` enum('book','comic') NOT NULL,
	`item_id` varchar(36) NOT NULL,
	`views` int NOT NULL DEFAULT 0,
	CONSTRAINT `daily_views_day_kind_item_id_pk` PRIMARY KEY(`day`,`kind`,`item_id`)
);
--> statement-breakpoint
ALTER TABLE `collections` ADD CONSTRAINT `collections_owner_reader_id_readers_id_fk` FOREIGN KEY (`owner_reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collections` ADD CONSTRAINT `collections_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collection_items` ADD CONSTRAINT `collection_items_collection_id_collections_id_fk` FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collection_items` ADD CONSTRAINT `collection_items_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collection_items` ADD CONSTRAINT `collection_items_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_comic_id_comics_id_fk` FOREIGN KEY (`comic_id`) REFERENCES `comics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `waitlist` ADD CONSTRAINT `waitlist_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `waitlist` ADD CONSTRAINT `waitlist_series_id_comic_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `comic_series`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `collections_status_idx` ON `collections` (`status`);--> statement-breakpoint
CREATE INDEX `collections_owner_idx` ON `collections` (`owner_reader_id`);--> statement-breakpoint
CREATE INDEX `collection_items_idx` ON `collection_items` (`collection_id`,`position`);--> statement-breakpoint
CREATE INDEX `reviews_book_idx` ON `reviews` (`book_id`,`status`);--> statement-breakpoint
CREATE INDEX `reviews_comic_idx` ON `reviews` (`comic_id`,`status`);--> statement-breakpoint
CREATE INDEX `waitlist_book_idx` ON `waitlist` (`book_id`);--> statement-breakpoint
CREATE INDEX `waitlist_series_idx` ON `waitlist` (`series_id`);--> statement-breakpoint
CREATE INDEX `search_queries_created_idx` ON `search_queries` (`created_at`);--> statement-breakpoint
CREATE INDEX `search_queries_query_idx` ON `search_queries` (`query`);
