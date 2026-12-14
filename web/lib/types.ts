export type BiologicalSex = "female" | "male" | "other";

export type ActivityLevel =
  | "sedentary"
  | "light"
  | "moderate"
  | "active"
  | "very_active";

export type MealType = "sabah" | "öğle" | "akşam" | "ara";

export type ReviewStatus = "pending_review" | "verified" | "approved" | "calibrated";

export type EstimatedMicronutrients = {
  magnesium_mg: number;
  iron_mg: number;
  potassium_mg: number;
  calcium_mg: number;
  zinc_mg: number;
  sodium_mg: number;
  fiber_g: number;
  vitamin_c_mg: number;
  vitamin_b12_mcg: number;
  folate_mcg: number;
};

export type PartialEstimatedMicronutrients = Partial<EstimatedMicronutrients>;

export type Clinic = {
  id: string;
  name: string;
  access_code: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  max_clients: number;
};

export type Client = {
  id: string;
  clinic_id: string;
  full_name: string;
  email: string | null;
  target_calories: number | null;
  target_protein: number | null;
  target_carbs: number | null;
  target_fat: number | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  biological_sex?: BiologicalSex | string | null;
  activity_level?: ActivityLevel | string | null;
  primary_goal?: string | null;
  allergies?: string[] | null;
  dietary_tags?: string[] | null;
  weekly_focus_note?: string | null;
  target_weight_kg?: number | null;
  daily_water_goal_ml?: number | null;
  created_at: string;
};

export type ClientWeightLog = {
  id: string;
  clinic_id: string;
  client_id: string;
  weight_kg: number;
  note: string | null;
  logged_at: string;
};

export type ClientWaterLog = {
  id: string;
  clinic_id: string;
  client_id: string;
  log_date: string;
  amount_ml: number;
  updated_at: string;
};

export type Meal = {
  id: string;
  client_id: string;
  image_url: string | null;
  ai_analysis_raw: {
    dish_name?: string;
    portion_estimate?: string;
    portion_label?: string;
    notes?: string;
    clinical_notes?: string;
    clinician_note?: string;
    ai_initial_kcal?: number;
    few_shot_examples_used?: number;
    preliminary_comment?: string;
    allergy_alert?: string | null;
  } | null;
  total_calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  meal_type: MealType;
  meal_context?: string | null;
  ai_kcal_min?: number | null;
  ai_kcal_max?: number | null;
  ai_confidence_score?: number | null;
  ai_uncertainty_reason?: string | null;
  review_status?: ReviewStatus | string | null;
  clinician_kcal?: number | null;
  clinician_macros?: {
    protein?: number | null;
    carbs?: number | null;
    fat?: number | null;
  } | null;
  clinician_note?: string | null;
  verified_at?: string | null;
  calibrated_at?: string | null;
  estimated_micronutrients?: PartialEstimatedMicronutrients | null;
  created_at: string;
};

export type CalibrationLogRecord = {
  id: string;
  clinic_id: string;
  dish_category: string;
  portion_label: string;
  ai_midpoint_kcal: number | null;
  clinician_ground_truth_kcal: number | null;
  error_delta_pct: number | null;
  created_at: string;
};

export type ClinicCalibrationMetrics = {
  avgDeltaPercent: number | null;
  avgSignedDeltaPercent: number | null;
  avgMaeKcal: number | null;
  calibratedCount: number;
  pendingReviewCount: number;
  sampleSize: number;
};

export type CalibrateMealInput = {
  meal: Meal;
  clinicianKcal: number;
  protein: number;
  carbs: number;
  fat: number;
  note: string;
  dishCategory?: string | null;
  portionLabel?: string | null;
};

export type AnalyzeMealAnalysis = {
  dish_name: string;
  portion_label: string;
  ai_kcal_min: number;
  ai_kcal_max: number;
  ai_confidence_score: number;
  ai_uncertainty_reason: string;
  protein: number;
  carbs: number;
  fat: number;
  estimated_micronutrients: EstimatedMicronutrients;
  clinical_notes: string;
  preliminary_comment?: string;
  allergy_alert?: string | null;
};

export type AnalyzeMealResponse = {
  analysis: AnalyzeMealAnalysis;
  total_calories: number;
  few_shot_examples_used: number;
  saved_meal: Meal | null;
};

export type ClientPortalClinic = {
  id: string;
  name: string;
  access_code: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
};

export type ClientPortalProfile = {
  id: string;
  full_name: string;
  target_calories: number | null;
  target_protein: number | null;
  target_carbs: number | null;
  target_fat: number | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  biological_sex?: BiologicalSex | string | null;
  activity_level?: ActivityLevel | string | null;
  primary_goal?: string | null;
  allergies?: string[] | null;
  dietary_tags?: string[] | null;
  weekly_focus_note?: string | null;
  target_weight_kg?: number | null;
  daily_water_goal_ml?: number | null;
};

export type ClientPortalMeal = Meal & {
  dish_name: string;
  portion_label: string | null;
  clinical_notes: string | null;
  preliminary_comment?: string | null;
  allergy_alert?: string | null;
  confidence_score: number | null;
  uncertainty_reason: string | null;
  macros: {
    protein: number;
    carbs: number;
    fat: number;
  };
};

export type ClientPortalClientSummary = {
  id: string;
  full_name: string;
};

export type ClientPortalResponse = {
  clinic: ClientPortalClinic;
  client: ClientPortalProfile;
  clients: ClientPortalClientSummary[];
  meals: ClientPortalMeal[];
  weight_logs: ClientWeightLog[];
  today_water_ml: number;
  today_date: string;
  fetched_at: string;
};

export type ClientPortalAnalyzeResponse = {
  analysis: AnalyzeMealAnalysis;
  total_calories: number;
  few_shot_examples_used: number;
  meal: ClientPortalMeal;
};

export type SafeMealSuggestion = {
  dish_name: string;
  portion_label: string;
  ingredients: string[];
  preparation_note: string;
  target_micronutrients: string[];
  estimated_calories: number;
  protein: number;
  carbs: number;
  fat: number;
  why_it_fits: string;
};

export type MealSuggestionDeficitItem = {
  key: string;
  label: string;
  unit: string;
  intake: number;
  target: number;
  percent: number;
};

export type MealSuggestionsResponse = {
  meal_type: MealType;
  suggestions: SafeMealSuggestion[];
  blocked_count: number;
  active_allergies: string[];
  active_dietary_tags: string[];
  active_shield_rules: string[];
  remaining_targets: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
  lowest_micronutrients: MealSuggestionDeficitItem[];
  empty_safe_message: string | null;
};
