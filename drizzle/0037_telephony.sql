CREATE TABLE "phone_checks" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "phone_checks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"phone_id" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"online" boolean NOT NULL,
	"latency_ms" integer
);
--> statement-breakpoint
CREATE TABLE "phone_strays" (
	"ip" text PRIMARY KEY NOT NULL,
	"hostname" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "phones" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "phones_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"extension" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"ip" text,
	"technology" text DEFAULT 'sip' NOT NULL,
	"user_agent" text,
	"state" text DEFAULT 'offline' NOT NULL,
	"latency_ms" integer,
	"failures" integer DEFAULT 0 NOT NULL,
	"important" boolean DEFAULT false NOT NULL,
	"alerted" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	CONSTRAINT "phones_extension_unique" UNIQUE("extension")
);
--> statement-breakpoint
ALTER TABLE "phone_checks" ADD CONSTRAINT "phone_checks_phone_id_phones_id_fk" FOREIGN KEY ("phone_id") REFERENCES "public"."phones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "phone_checks_phone_id_checked_at_index" ON "phone_checks" USING btree ("phone_id","checked_at");