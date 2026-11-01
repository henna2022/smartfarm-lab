/** Binary F1 from counts. Null means neither actual nor predicted positives exist.
 * Unlike the precision/recall form, this remains defined when TP=0 and FP+FN>0.
 */
export function binaryF1(tp: number, fp: number, fn: number): number | null {
  const denominator = 2 * tp + fp + fn;
  return denominator > 0 ? (2 * tp) / denominator : null;
}
