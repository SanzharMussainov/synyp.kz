import { seedExamComponents } from "./exam-components-seed";
import type { Prisma } from "@/generated/prisma/client";

export const subjectCatalog = [
  [
    "school",
    "Школьные предметы",
    "mathematics:Математика|algebra:Алгебра|geometry:Геометрия|physics:Физика|chemistry:Химия|biology:Биология|geography:География|kazakhstan-history:История Казахстана|world-history:Всемирная история|russian:Русский язык|kazakh:Казахский язык|literature:Литература|informatics:Информатика|primary-school:Начальная школа|preschool:Подготовка к школе|astronomy:Астрономия|natural-science:Естествознание",
  ],
  [
    "languages",
    "Иностранные языки",
    "english:Английский язык|german:Немецкий язык|french:Французский язык|spanish:Испанский язык|chinese:Китайский язык|korean:Корейский язык|japanese:Японский язык|turkish:Турецкий язык|italian:Итальянский язык|arabic:Арабский язык|polish:Польский язык|czech:Чешский язык|portuguese:Португальский язык|greek:Греческий язык|hebrew:Иврит|hindi:Хинди|latin:Латынь|ukrainian:Украинский язык|uzbek:Узбекский язык|armenian:Армянский язык|azerbaijani:Азербайджанский язык|romanian:Румынский язык|slovak:Словацкий язык|serbian:Сербский язык|bulgarian:Болгарский язык|persian:Персидский язык|sign-language:Язык жестов",
  ],
  [
    "university",
    "Университет и наука",
    "higher-math:Высшая математика|calculus:Математический анализ|linear-algebra:Линейная алгебра|discrete-math:Дискретная математика|probability:Теория вероятностей|statistics:Статистика|differential-equations:Дифференциальные уравнения|mechanics:Теоретическая механика|analytical-geometry:Аналитическая геометрия|biochemistry:Биохимия|ecology:Экология|genetics:Генетика|critical-thinking:Критическое мышление|problem-solving:Решение задач",
  ],
  [
    "technology",
    "Программирование и технологии",
    "programming:Программирование|python:Python|java:Java|cpp:C++|web-development:Веб-разработка|algorithms:Алгоритмы|robotics:Робототехника|electrical-engineering:Электротехника|computer-literacy:Компьютерная грамотность|databases:Базы данных|data-analysis:Анализ данных|engineering-drawing:Черчение и проектирование",
  ],
  [
    "business",
    "Бизнес и общественные науки",
    "economics:Экономика|finance:Финансы|accounting:Бухгалтерский учёт|marketing:Маркетинг|econometrics:Эконометрика|law:Правоведение|philosophy:Философия|sociology:Социология|logic:Логика|political-science:Политология|audit:Аудит",
  ],
  [
    "arts",
    "Искусство и навыки",
    "music:Музыка|piano:Фортепиано|guitar:Гитара|vocal:Вокал|dombra:Домбра|kobyz:Кобыз|drawing:Рисование|painting:Живопись|graphic-design:Графический дизайн|chess:Шахматы|dance:Танцы|public-speaking:Ораторское искусство|violin:Скрипка|flute:Флейта|drums:Барабаны|saxophone:Саксофон|solfeggio:Сольфеджио|photography:Фотография|calligraphy:Каллиграфия|web-design:Веб-дизайн|acting:Актёрское мастерство|sewing:Крой и шитьё|speed-reading:Скорочтение",
  ],
] as const;
export const educationCatalog = [
  ...Array.from({ length: 11 }, (_, i) => [`grade-${i + 1}`, `${i + 1} класс`]),
  ["preschool", "Подготовка к школе"],
  ["students", "Студенты"],
  ["adults", "Взрослые"],
  ["beginner", "Начинающий"],
  ["intermediate", "Средний"],
  ["advanced", "Продвинутый"],
];
export const examCatalog = [
  "ent:ЕНТ",
  "ielts:IELTS",
  "toefl:TOEFL",
  "sat:SAT",
  "nuet:NUET",
  "nish:НИШ",
  "bil:БИЛ",
  "gcse:GCSE",
  "igcse:IGCSE",
  "a-level:A-Level",
  "act:ACT",
  "gre:GRE",
  "gmat:GMAT",
  "delf:DELF",
  "testdaf:TestDaF",
];
export async function seedTaxonomies(tx: Prisma.TransactionClient) {
  const subjectIds = new Map<string, string>();
  for (const [slug, name, subjects] of subjectCatalog) {
    const category = await tx.category.upsert({
      where: { slug },
      update: {},
      create: { slug, name },
    });
    for (const entry of subjects.split("|")) {
      const [subjectSlug, subjectName] = entry.split(":") as [string, string];
      const existing = await tx.subject.findFirst({
        where: {
          OR: [
            { slug: subjectSlug },
            { name: { equals: subjectName, mode: "insensitive" } },
          ],
        },
        orderBy: { slug: "asc" },
      });
      const subject =
        existing ||
        (await tx.subject.create({
          data: {
            slug: subjectSlug,
            name: subjectName,
            categoryId: category.id,
            description: `Занятия по направлению «${subjectName}»: программы преподавателей, расписание и условия обучения в группе.`,
          },
        }));
      subjectIds.set(subjectName, subject.id);
      if (existing?.slug.startsWith("demo-"))
        await tx.subject.update({
          where: { id: existing.id },
          data: { categoryId: category.id },
        });
    }
  }
  for (const [slug, name] of educationCatalog) {
    const existing = await tx.educationLevel.findFirst({
      where: {
        OR: [
          { slug: slug! },
          {
            name: {
              in:
                name === "Взрослые"
                  ? [name, "Для взрослых", "Для взрослых · демо"]
                  : [name!, `${name} · демо`],
            },
          },
        ],
      },
    });
    if (!existing)
      await tx.educationLevel.create({ data: { slug: slug!, name: name! } });
    else if (existing.name.endsWith(" · демо"))
      await tx.educationLevel.update({
        where: { id: existing.id },
        data: { name: name! },
      });
  }
  for (const entry of examCatalog) {
    const [slug, name] = entry.split(":") as [string, string];
    const existing = await tx.examType.findFirst({
      where: { OR: [{ slug }, { name }, { name: `${name} · демо` }] },
    });
    if (!existing) await tx.examType.create({ data: { slug, name } });
    else if (existing.name.endsWith(" · демо"))
      await tx.examType.update({ where: { id: existing.id }, data: { name } });
  }
  await seedExamComponents(tx, subjectIds);
  await tx.city.upsert({
    where: { slug: "almaty" },
    update: {},
    create: {
      slug: "almaty",
      name: "Алматы",
      description:
        "Групповые занятия в Алматы: программы, место проведения и расписание преподавателей.",
    },
  });
}
