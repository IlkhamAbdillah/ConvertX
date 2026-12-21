/**
 * A conversion failure whose message tells the user what to do (start Ollama, pull a model). The
 * UI shows the message instead of "Failed, check logs".
 */
export class ConverterError extends Error {
  override name = "ConverterError";
}
