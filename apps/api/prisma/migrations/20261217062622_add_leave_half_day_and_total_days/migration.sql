-- AlterTable
ALTER TABLE "leaves" ADD COLUMN     "half_day_session" VARCHAR(20),
ADD COLUMN     "is_half_day" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "total_days" DECIMAL(5,1) NOT NULL DEFAULT 1;
