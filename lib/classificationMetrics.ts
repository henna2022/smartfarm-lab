/** 이진 F1 = 2TP÷(2TP+FP+FN). 2·P·R÷(P+R)과 같은 값인데 TP=0 이어도 0÷0(NaN)이 안 된다.
 *  null 은 분모 0(양성 판정도 실제 양성도 없음)이라 정의되지 않는다는 뜻. */
export function binaryF1(tp: number, fp: number, fn: number): number | null {
  const denominator = 2 * tp + fp + fn;
  return denominator > 0 ? (2 * tp) / denominator : null;
}
