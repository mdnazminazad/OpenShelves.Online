CREATE TABLE `book_documents` (
	`id` varchar(36) NOT NULL,
	`book_id` varchar(36),
	`status` enum('queued','extracting','analyzing','generating_cover','ready','failed') NOT NULL DEFAULT 'queued',
	`original_name` varchar(255) NOT NULL,
	`bytes` bigint NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`page_count` int,
	`storage_key` varchar(255),
	`text_key` varchar(255),
	`result` json,
	`cover_media_id` varchar(36),
	`error` varchar(500),
	`attempts` int NOT NULL DEFAULT 0,
	`started_at` datetime(3),
	`finished_at` datetime(3),
	`reviewed_at` datetime(3),
	`source_deleted_at` datetime(3),
	`created_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `book_documents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `book_documents` ADD CONSTRAINT `book_documents_book_id_books_id_fk` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `book_documents` ADD CONSTRAINT `book_documents_cover_media_id_media_id_fk` FOREIGN KEY (`cover_media_id`) REFERENCES `media`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `book_documents` ADD CONSTRAINT `book_documents_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `book_documents_status_idx` ON `book_documents` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `book_documents_sha_idx` ON `book_documents` (`sha256`);--> statement-breakpoint
CREATE INDEX `book_documents_book_idx` ON `book_documents` (`book_id`);