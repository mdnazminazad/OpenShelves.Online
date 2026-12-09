ALTER TABLE `visual_versions` MODIFY COLUMN `publish_at` datetime(3);--> statement-breakpoint
ALTER TABLE `visual_versions` MODIFY COLUMN `created_at` datetime(3) NOT NULL;