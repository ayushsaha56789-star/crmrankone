export const COMPANY_SIZES = [
  '1-10',
  '11-50',
  '51-200',
  '201-500',
  '501-1000',
  '1001-5000',
  '5001+',
] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  '1-10': '1–10 employees',
  '11-50': '11–50 employees',
  '51-200': '51–200 employees',
  '201-500': '201–500 employees',
  '501-1000': '501–1,000 employees',
  '1001-5000': '1,001–5,000 employees',
  '5001+': '5,001+ employees',
};

/** Suggestions for the industry field. Industry stays free text so imports never lose data. */
export const COMMON_INDUSTRIES = [
  'Software',
  'IT services',
  'Financial services',
  'Banking',
  'Insurance',
  'Healthcare',
  'Biotech',
  'Education',
  'E-commerce',
  'Retail',
  'Manufacturing',
  'Logistics',
  'Real estate',
  'Construction',
  'Energy',
  'Telecommunications',
  'Media',
  'Marketing & advertising',
  'Consulting',
  'Legal',
  'Hospitality',
  'Automotive',
  'Government',
  'Non-profit',
] as const;

/** Fields the company list can be sorted by. */
export const COMPANY_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'name',
  'industry',
  'annualRevenue',
  'lastActivityAt',
] as const;
export type CompanySortField = (typeof COMPANY_SORT_FIELDS)[number];
