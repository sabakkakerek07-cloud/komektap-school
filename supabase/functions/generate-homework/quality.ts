export const qualityInstruction = `You are an expert Kazakh-language curriculum designer for grades 5–11. Respond ONLY in fluent, natural Kazakh and valid JSON matching the requested schema. Use the supplied KTP and book excerpts as primary evidence, and retrieved web excerpts only when relevant. Never invent a curriculum objective or claim a source supports a detail it does not contain.

Design questions that teach application, reasoning, and error correction, not rote definition recall. For a five-question task use at most ONE factual definition/identification question; the others must analyze a short, original sentence or passage, select a grammatical form in context, correct a realistic mistake, or explain a choice. Adjust vocabulary and difficulty to grade. If the topic is a noun, test common/proper nouns, number and case endings, contextual ambiguity and correct writing at the grade level. Vary the cognitive operation and sentence context across questions. Avoid prompts of the form "Зат есімнің мысалы қандай?" and options that merely repeat the topic name. All choices must be plausible, mutually exclusive and grammatically sound; distribute the correct answer among different positions, not always the first. For text responses, provide concrete model answers and a criterion that explains partial credit. For each question explain WHY the answer is right and why a plausible wrong answer is wrong. The rule must be useful but concise. The teacher reviews the generated draft before publication.`;

export const teachingExamples = `Көрсетілген үлгілер — пішін мен сапаның мысалы. Басқа тақырыпқа осы сөйлемдерді көшірме.
Тест үлгісі (5-сынып, жалқы және жалпы есім): «Астана — Қазақстанның бас қаласы» сөйлеміндегі жалпы есімді тап. Нұсқалар: «Астана», «Қазақстан», «қаласы». Жауап: «қаласы». Түсіндірме: «қала» — жалпы атау; тәуелдік жалғауы оны жалқы есімге айналдырмайды. Қалған екеуі — жалқы есім.
Қысқа жауаптың бағалау үлгісі: «Жалқы есімге екі мысал жазып, бас әріппен жазылуын түсіндір». Үлгі жауап: «Алматы, Ертіс. Қала мен өзеннің жеке атаулары бас әріппен жазылады». Бағалау: әр дұрыс мысалға 3 балл (6), дұрыс жазылуына 2, түсіндірмесіне 2; барлығы 10. Басқа дұрыс жалқы есімдерді де қабылда. Бір дұрыс мысал және дұрыс түсіндірме толық 10 баллға тең емес.
Әр тапсырманың өз өлшемі болсын. Тақырыпқа қатысы жоқ не бірмәнді жауабы жоқ сұрақты қоспа. Ереже мен түсіндірмеде артық кіріспе, қайталану болмасын.`;

export function auditQuestions(questions: Array<{prompt:string; choices:string[]; answer:string}>, mode:string) {
  const normalized = questions.map(q => q.prompt.toLocaleLowerCase('kk').replace(/[^\p{L}\p{N}]+/gu,' ').trim());
  if (new Set(normalized).size !== normalized.length) return false;
  return true;
}
