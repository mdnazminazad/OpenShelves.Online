CREATE TABLE `reader_shelf` (
	`reader_id` varchar(36) NOT NULL,
	`book_id` varchar(36) NOT NULL,
	`status` enum('want_to_read','reading','finished') NOT NULL DEFAULT 'want_to_read',
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `reader_shelf_reader_id_book_id_pk` PRIMARY KEY(`reader_id`,`book_id`)
);
--> statement-breakpoint
CREATE TABLE `reader_subscriptions` (
	`id` varchar(36) NOT NULL,
	`reader_id` varchar(36) NOT NULL,
	`plan_id` varchar(40) NOT NULL,
	`billing_cycle` enum('monthly','annual') NOT NULL DEFAULT 'monthly',
	`status` enum('active','paused','cancelled') NOT NULL DEFAULT 'active',
	`genres` json,
	`reading_goal` varchar(60),
	`selected_book_ids` json,
	`shipping_name` varchar(160) NOT NULL,
	`shipping_street` varchar(240) NOT NULL,
	`shipping_city` varchar(120) NOT NULL,
	`shipping_country` varchar(120) NOT NULL,
	`shipping_postal_code` varchar(40) NOT NULL,
	`next_shipment_date` varchar(20) NOT NULL,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `reader_subscriptions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `reader_shelf` ADD CONSTRAINT `reader_shelf_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_shelf` ADD CONSTRAINT `reader_shelf_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reader_subscriptions` ADD CONSTRAINT `reader_subscriptions_reader_id_readers_id_fk` FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `reader_shelf_reader_idx` ON `reader_shelf` (`reader_id`);--> statement-breakpoint
CREATE INDEX `reader_subs_reader_idx` ON `reader_subscriptions` (`reader_id`,`created_at`);