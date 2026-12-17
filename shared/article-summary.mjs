export function articleSummary({lesson_id, title, topic, created_at, word_count, target_words = []}) {
  return {lesson_id, title, topic, created_at, word_count, keywords:target_words.map(item => item.word)};
}
