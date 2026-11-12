import type { Prisma } from "@/generated/prisma/client";
export const componentDefinitions = [
  ["math", "Math / Математика", "Математика"],
  [
    "critical-thinking-problem-solving",
    "Critical Thinking and Problem Solving / Критическое мышление и решение задач",
    "Критическое мышление",
  ],
  [
    "reading-writing",
    "Reading and Writing / Чтение и письмо",
    "Английский язык",
  ],
  ["reading", "Reading / Чтение", "Английский язык"],
  ["writing", "Writing / Письмо", "Английский язык"],
  ["listening", "Listening / Аудирование", "Английский язык"],
  ["speaking", "Speaking / Говорение", "Английский язык"],
  ["math-literacy", "Математическая грамотность", "Математика"],
  ["reading-literacy", "Грамотность чтения", "Русский язык"],
  ["kazakhstan-history", "История Казахстана", "История Казахстана"],
  [
    "quantitative-characteristics",
    "Количественные характеристики",
    "Математика",
  ],
  ["natural-science", "Естествознание", "Естествознание"],
  ["kazakh", "Казахский язык", "Казахский язык"],
  ["russian", "Русский язык", "Русский язык"],
  ["english", "Английский язык", "Английский язык"],
  ["math-logic", "Математика и логика", "Логика"],
  ["spoken-language", "Spoken Language / Устная речь", "Английский язык"],
  ["pure-math", "Pure Mathematics / Чистая математика", "Высшая математика"],
  ["mechanics", "Mechanics / Механика", "Теоретическая механика"],
  [
    "probability-statistics",
    "Probability and Statistics / Вероятность и статистика",
    "Теория вероятностей",
  ],
] as const;
export const examSpecifications = [
  [
    "nuet",
    "NUET",
    "NUET 2026",
    "https://cps.nu.edu.kz/ru/admissions",
    ["math", "critical-thinking-problem-solving"],
  ],
  [
    "sat",
    "SAT",
    "Digital SAT",
    "https://satsuite.collegeboard.org/sat/whats-on-the-test/structure",
    ["math", "reading-writing"],
  ],
  [
    "ielts",
    "IELTS",
    "IELTS Academic",
    "https://ielts.org/take-a-test/test-types/ielts-academic-test",
    ["reading", "writing", "listening", "speaking"],
  ],
  [
    "toefl",
    "TOEFL",
    "TOEFL iBT 2026",
    "https://www.ets.org/toefl/test-takers/ibt/about/content.html",
    ["reading", "writing", "listening", "speaking"],
  ],
  [
    "ent",
    "ЕНТ",
    "ЕНТ 2026",
    "https://www.gov.kz/org/sci/press/news/details/1197627?lang=ru",
    ["math-literacy", "reading-literacy", "kazakhstan-history"],
  ],
  [
    "nish",
    "НИШ",
    "Конкурсный отбор в 7 класс, НИШ",
    "https://trialtest.nis.edu.kz/info/",
    [
      "math",
      "quantitative-characteristics",
      "natural-science",
      "kazakh",
      "russian",
      "english",
    ],
  ],
  [
    "bil",
    "БИЛ",
    "Два блока вступительного экзамена БИЛ",
    "https://bil.edu.kz/",
    ["math-logic", "reading-literacy"],
  ],
  [
    "gcse",
    "GCSE",
    "AQA GCSE English Language 8700",
    "https://www.aqa.org.uk/subjects/english/gcse/english-8700/specification/scheme-of-assessment",
    ["spoken-language"],
  ],
  [
    "igcse",
    "IGCSE",
    "Cambridge IGCSE English as a Second Language 0510 (2024–2026)",
    "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-english-second-language-oral-endorsement-0510/",
    ["reading-writing", "listening", "speaking"],
  ],
  [
    "a-level",
    "A-Level",
    "Cambridge AS & A Level Mathematics 9709 (2026–2027)",
    "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-mathematics-9709/",
    ["pure-math", "mechanics", "probability-statistics"],
  ],
] as const;
export async function seedExamComponents(
  tx: Prisma.TransactionClient,
  subjectIds: Map<string, string>,
) {
  for (const [slug, name, subjectName] of componentDefinitions) {
    const subjectId = subjectIds.get(subjectName);
    if (!subjectId) throw new Error("Incomplete reference catalog.");
    await tx.examComponent.upsert({
      where: { slug },
      update: {},
      create: { slug, name, subjectId },
    });
  }
  for (const [
    slug,
    name,
    specification,
    sourceUrl,
    parts,
  ] of examSpecifications) {
    const exam = await tx.examType.findFirstOrThrow({
      where: { OR: [{ slug }, { name }] },
    });
    for (const part of parts) {
      const component = await tx.examComponent.findUniqueOrThrow({
        where: { slug: part },
      });
      await tx.examComponentLink.upsert({
        where: {
          examId_componentId: { examId: exam.id, componentId: component.id },
        },
        update: {},
        create: {
          examId: exam.id,
          componentId: component.id,
          specification,
          sourceUrl,
          checkedAt: new Date("2026-11-12T00:00:00Z"),
        },
      });
    }
  }
}
