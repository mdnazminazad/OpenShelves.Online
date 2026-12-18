ALTER TABLE `categories` ADD `parent_id` varchar(36);--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_categories_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `categories_parent_idx` ON `categories` (`parent_id`);--> statement-breakpoint
-- the seven genres the home page offers; any that already exist (by name or address) are left as they are
INSERT IGNORE INTO `categories` (`id`, `name`, `slug`, `created_at`) VALUES
  ('a9270878-063d-4bbb-b41b-10da4169e844', 'Fiction', 'fiction', UTC_TIMESTAMP()),
  ('54f8ae43-1b81-41e5-872b-787ea7603ed9', 'Non-fiction', 'non-fiction', UTC_TIMESTAMP()),
  ('57cf59ef-aaed-49e7-83ac-2515d26f63ba', 'Romance', 'romance', UTC_TIMESTAMP()),
  ('975a825f-a89a-4ad7-9e62-5d320497e005', 'Thriller', 'thriller', UTC_TIMESTAMP()),
  ('97d4e10e-c5c5-4524-bc7f-ce31f629a40a', 'Sci-Fi', 'sci-fi', UTC_TIMESTAMP()),
  ('77ade253-1adf-42e0-a27a-e0eb3fc8a248', 'Fantasy', 'fantasy', UTC_TIMESTAMP()),
  ('506cab89-6953-4446-a734-f90fa2963443', 'Self-Help', 'self-help', UTC_TIMESTAMP());
