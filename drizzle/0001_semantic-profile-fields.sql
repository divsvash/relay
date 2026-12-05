ALTER TABLE `candidate_profiles` ADD `location` text;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `professional_summary` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `employment_history` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `projects` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `education_details` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `certifications` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `candidate_profiles` ADD `achievements` text DEFAULT '[]' NOT NULL;
