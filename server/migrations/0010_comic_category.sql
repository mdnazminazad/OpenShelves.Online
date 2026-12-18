ALTER TABLE `comics` ADD `category_id` varchar(36);--> statement-breakpoint
ALTER TABLE `comics` ADD CONSTRAINT `comics_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `comics_category_idx` ON `comics` (`category_id`);
