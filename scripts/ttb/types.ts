export type SummaryRow = {
  source: "ttb";
  ttb_id: string;
  permit_no: string | null;
  serial_no: string | null;
  completed_date: string;
  fanciful_name: string | null;
  brand_name: string | null;
  origin_code: string | null;
  origin_desc: string | null;
  class_type_code: string | null;
  class_type_desc: string | null;
  detail_url: string;
};

export type DetailRecord = {
  source: "ttb-detail";
  ttb_id: string;
  status: string | null;
  vendor_code: string | null;
  serial_no: string | null;
  class_type: string | null;
  origin: string | null;
  brand_name: string | null;
  fanciful_name: string | null;
  type_of_application: string | null;
  for_sale_in: string | null;
  total_bottle_capacity: string | null;
  wine_vintage: string | null;
  formula: string | null;
  approval_date: string | null;
  qualifications: string[];
  plant_principal: { permit_no: string | null; name: string | null; address: string | null };
  plant_other: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_fax: string | null;
  images: LabelImage[];
  fetched_at: string;
};

export type LabelImage = {
  image_type: string | null;     // e.g. "Brand (front) or keg collar", "Back"
  dimensions: string | null;     // raw inches text from the form
  url: string;                   // absolute URL to the JPG
  alt: string | null;
};

export type DayStatus = "pending" | "in_progress" | "complete" | "failed";
export type DetailStatus = "in_progress" | "complete" | "failed";

export type DayState = {
  status: DayStatus;
  expected: number;
  captured: number;
  attempts: number;
  lastAttemptAt?: string;
  lastError?: string;
  completedAt?: string;
};

export type DetailState = {
  status: DetailStatus;
  attempts: number;
  lastAttemptAt?: string;
  lastError?: string;
  completedAt?: string;
};

export type FailureEvent = {
  at: string;
  kind: "summary" | "detail";
  target: string;
  message: string;
};

export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export type JobKind = "summary" | "detail";

export type SummaryJobParams = { from: string; to: string; retryFailed: boolean };
export type DetailJobParams = { since: string | null; limit: number | null; retryFailed: boolean };

export type Job =
  | (BaseJob & { kind: "summary"; params: SummaryJobParams })
  | (BaseJob & { kind: "detail"; params: DetailJobParams });

type BaseJob = {
  id: string;
  status: JobStatus;
  enqueuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  message: string;
  progress: { processed: number; total: number; added: number };
  error?: string;
  cancelRequested: boolean;
};

export type State = {
  version: 1;
  summaries: Record<string, DayState>;
  details: Record<string, DetailState>;
  jobs: Job[];
  failures: FailureEvent[];
};
