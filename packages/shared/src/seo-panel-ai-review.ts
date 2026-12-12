/** مرور متنی سئو/فروش با مدل پنل — فقط بر اساس شواهد JSON؛ نه جایگزین اندازه‌گیری HTML */
export interface SeoPanelAiReview {
  generatedAt: string;
  summary: string;
  onPage: string;
  offPage: string;
  needFitNote: string;
  cautions: string[];
  /** همیشه true: خروجی باید به evidencePack وصل باشد */
  evidenceBound: true;
}