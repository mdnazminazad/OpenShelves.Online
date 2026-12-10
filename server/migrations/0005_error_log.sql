CREATE TABLE `error_log` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`request_id` varchar(40),
	`method` varchar(10),
	`route` varchar(200),
	`status_code` int,
	`message` varchar(500) NOT NULL,
	`stack` text,
	`user_id` varchar(36),
	`ip` varchar(64),
	CONSTRAINT `error_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `error_log_created_idx` ON `error_log` (`created_at`);