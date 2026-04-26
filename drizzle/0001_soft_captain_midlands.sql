CREATE TABLE `ttb_cola_detail` (
	`ttb_id` text PRIMARY KEY NOT NULL,
	`status` text,
	`vendor_code` text,
	`serial_no` text,
	`class_type` text,
	`origin` text,
	`brand_name` text,
	`fanciful_name` text,
	`type_of_application` text,
	`for_sale_in` text,
	`total_bottle_capacity` text,
	`wine_vintage` text,
	`formula` text,
	`approval_date` text,
	`qualifications` text,
	`plant_permit_no` text,
	`plant_name` text,
	`plant_address` text,
	`plant_other` text,
	`contact_name` text,
	`contact_phone` text,
	`contact_fax` text,
	`fetched_at` integer NOT NULL,
	`ingested_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ttb_cola_image` (
	`ttb_id` text NOT NULL,
	`url` text NOT NULL,
	`image_type` text,
	`dimensions` text,
	`alt` text,
	PRIMARY KEY(`ttb_id`, `url`),
	FOREIGN KEY (`ttb_id`) REFERENCES `ttb_cola_detail`(`ttb_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ttb_cola_image_ttb_idx` ON `ttb_cola_image` (`ttb_id`);--> statement-breakpoint
CREATE TABLE `ttb_cola_summary` (
	`ttb_id` text PRIMARY KEY NOT NULL,
	`permit_no` text,
	`serial_no` text,
	`completed_date` text NOT NULL,
	`fanciful_name` text,
	`brand_name` text,
	`origin_code` text,
	`origin_desc` text,
	`class_type_code` text,
	`class_type_desc` text,
	`detail_url` text NOT NULL,
	`ingested_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ttb_cola_summary_completed_idx` ON `ttb_cola_summary` (`completed_date`);--> statement-breakpoint
CREATE INDEX `ttb_cola_summary_class_idx` ON `ttb_cola_summary` (`class_type_desc`);