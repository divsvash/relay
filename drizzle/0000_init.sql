CREATE TABLE `candidate_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`current_role` text DEFAULT '' NOT NULL,
	`education` text DEFAULT '' NOT NULL,
	`experience_summary` text DEFAULT '' NOT NULL,
	`skills` text NOT NULL,
	`technologies` text NOT NULL,
	`interests` text NOT NULL,
	`preferred_company_stages` text NOT NULL,
	`preferred_industries` text NOT NULL,
	`preferred_locations` text NOT NULL,
	`resume_text` text DEFAULT '' NOT NULL,
	`resume_filename` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`founder_id` text NOT NULL,
	`startup_id` text,
	`subject` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`personalization_evidence` text NOT NULL,
	`status` text DEFAULT 'generated' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`founder_id`) REFERENCES `founders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`startup_id`) REFERENCES `startups`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `founder_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`founder_id` text NOT NULL,
	`source_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`founder_id`) REFERENCES `founders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `founder_sources_pair_unique` ON `founder_sources` (`founder_id`,`source_id`);--> statement-breakpoint
CREATE TABLE `founders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`designation` text,
	`bio` text,
	`linkedin_url` text,
	`email` text,
	`email_status` text DEFAULT 'unknown' NOT NULL,
	`location` text,
	`experience` text,
	`education` text,
	`skills` text NOT NULL,
	`primary_startup_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`primary_startup_id`) REFERENCES `startups`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `founders_linkedin_url_unique` ON `founders` (`linkedin_url`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_profile_id` text NOT NULL,
	`founder_id` text NOT NULL,
	`startup_id` text,
	`overall_score` real NOT NULL,
	`score_breakdown` text NOT NULL,
	`match_reasons` text NOT NULL,
	`evidence_references` text NOT NULL,
	`computed_at` text NOT NULL,
	FOREIGN KEY (`candidate_profile_id`) REFERENCES `candidate_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`founder_id`) REFERENCES `founders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`startup_id`) REFERENCES `startups`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `matches_candidate_founder_startup_unique` ON `matches` (`candidate_profile_id`,`founder_id`,`startup_id`);--> statement-breakpoint
CREATE TABLE `meetings` (
	`id` text PRIMARY KEY NOT NULL,
	`outreach_id` text NOT NULL,
	`founder_id` text NOT NULL,
	`title` text NOT NULL,
	`scheduled_at` text NOT NULL,
	`meeting_url` text,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`outreach_id`) REFERENCES `outreach`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`founder_id`) REFERENCES `founders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `outreach` (
	`id` text PRIMARY KEY NOT NULL,
	`founder_id` text NOT NULL,
	`startup_id` text,
	`draft_id` text,
	`status` text DEFAULT 'contacted' NOT NULL,
	`contacted_at` text NOT NULL,
	`last_activity_at` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`founder_id`) REFERENCES `founders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`startup_id`) REFERENCES `startups`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`draft_id`) REFERENCES `email_drafts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `outreach_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`outreach_id` text NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`outreach_id`) REFERENCES `outreach`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`title` text,
	`publisher` text,
	`source_type` text DEFAULT 'webpage' NOT NULL,
	`accessed_at` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_url_unique` ON `sources` (`url`);--> statement-breakpoint
CREATE TABLE `startup_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`startup_id` text NOT NULL,
	`source_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`startup_id`) REFERENCES `startups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `startup_sources_pair_unique` ON `startup_sources` (`startup_id`,`source_id`);--> statement-breakpoint
CREATE TABLE `startups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`website` text,
	`domain` text,
	`description` text,
	`industry` text,
	`stage` text,
	`headquarters` text,
	`locations` text NOT NULL,
	`technologies` text NOT NULL,
	`hiring_signals` text NOT NULL,
	`size` text,
	`founded_year` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `startups_slug_unique` ON `startups` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `startups_domain_unique` ON `startups` (`domain`);