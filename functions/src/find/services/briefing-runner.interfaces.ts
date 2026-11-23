export interface IBriefingRunResult {
  briefingId: string;
  status: Afterword.Firestore.Briefing.BriefingStatus;
  sent: boolean;
  warning?: string;
}
