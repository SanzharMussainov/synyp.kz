import { db } from "../src/lib/db";

// Только синтетические примеры. Никогда не использовать для импорта настоящих объявлений.
export async function createCatalogFixture() {
  return db.$transaction(
    async (db) => {
      const now = new Date();
      const category = await db.category.upsert({
        where: { slug: "demo-new-skills" },
        update: {},
        create: { slug: "demo-new-skills", name: "Новые навыки · демо" },
      });
      const school = await db.category.upsert({
        where: { slug: "demo-school" },
        update: {},
        create: { slug: "demo-school", name: "Школа и экзамены · демо" },
      });
      const subjects = [];
      for (const [slug, name, description, categoryId] of [
        [
          "demo-math",
          "Математика",
          "Синтетический раздел: разбор алгебры, геометрии и задач в небольших группах. Примеры расписаний для школьных уровней и подготовки к ЕНТ.",
          school.id,
        ],
        [
          "demo-english",
          "Английский язык",
          "Синтетический раздел: разговорная практика, словарный запас и грамматика для взрослых. Сравните примеры онлайн-занятий и встреч в городе.",
          category.id,
        ],
        [
          "demo-python",
          "Программирование",
          "Синтетический раздел: основы Python, алгоритмы и учебные проекты для начинающих. Групповой формат для освоения нового профессионального навыка.",
          category.id,
        ],
        [
          "demo-music",
          "Музыка",
          "Синтетический раздел: основы ритма, нотной грамоты и совместного музицирования. Демонстрация творческого направления вне школьной программы.",
          category.id,
        ],
      ] as const)
        subjects.push(
          (await db.subject.findFirst({
            where: { name: { equals: name, mode: "insensitive" } },
          })) ??
            (await db.subject.upsert({
              where: { slug },
              update: {},
              create: { slug, name, description, categoryId },
            })),
        );
      const city = await db.city.upsert({
        where: { slug: "demo-almaty" },
        update: {},
        create: {
          slug: "demo-almaty",
          name: "Алматы · демо",
          description:
            "Синтетическая подборка очных занятий в Алматы. Здесь показаны примеры групп с местным расписанием; адреса и предложения не являются реальными.",
        },
      });
      const adult =
        (await db.educationLevel.findFirst({
          where: {
            name: { in: ["Взрослые", "Для взрослых", "Для взрослых · демо"] },
          },
        })) ??
        (await db.educationLevel.upsert({
          where: { slug: "demo-adults" },
          update: {},
          create: { slug: "demo-adults", name: "Для взрослых · демо" },
        }));
      const level =
        (await db.educationLevel.findFirst({
          where: { name: { in: ["9 класс", "9 класс · демо"] } },
        })) ??
        (await db.educationLevel.upsert({
          where: { slug: "demo-grade-9" },
          update: {},
          create: { slug: "demo-grade-9", name: "9 класс · демо" },
        }));
      const exam =
        (await db.examType.findFirst({
          where: { name: { in: ["ЕНТ", "ЕНТ · демо"] } },
        })) ??
        (await db.examType.upsert({
          where: { slug: "demo-ent" },
          update: {},
          create: { slug: "demo-ent", name: "ЕНТ · демо" },
        }));
      let teacher = await db.user.findUnique({
        where: { email: "catalog-fixture@example.test" },
      });
      if (teacher) {
        const existing = await db.teacherProfile.findUnique({
          where: { userId: teacher.id },
        });
        if (!existing?.isDemo)
          throw new Error(
            "Конфликт синтетической записи: существующий аккаунт не изменён.",
          );
        return {
          teacherId: teacher.id,
          subject: subjects[0]!.slug,
          city: city.slug,
        };
      }
      teacher = await db.user.create({
        data: {
          name: "SYNTHETIC_PRIVATE_NAME",
          email: "catalog-fixture@example.test",
          phone: "+77000000000",
          role: "TEACHER",
          emailVerified: true,
          teacherProfile: {
            create: {
              displayName: "SYNTHETIC_UNREVIEWED_NAME",
              slug: "demo-teacher",
              isDemo: true,
            },
          },
        },
      });
      const profileRevision = await db.teacherProfileRevision.create({
        data: {
          profileId: teacher.id,
          displayName: "Демо-преподаватель",
          biography:
            "Синтетический профиль для проверки каталога. Показывает, как будет выглядеть одобренное описание опыта и подхода к занятиям. Это не реальный преподаватель.",
          status: "APPROVED",
          approvedAt: now,
        },
      });
      await db.teacherProfile.update({
        where: { userId: teacher.id },
        data: { publishedRevisionId: profileRevision.id },
      });
      for (let i = 0; i < 12; i++) {
        const group = await db.group.create({
          data: {
            teacherId: teacher.id,
            slug: `demo-lesson-${i + 1}`,
            status: i === 11 ? "DRAFT" : "PUBLISHED",
            isDemo: true,
            capacity: 8,
            externallyOccupiedSeats: i === 0 ? 8 : i % 4,
            publishedAt: new Date(now.getTime() - i * 1000),
          },
        });
        const subject = subjects[i % 4]!;
        const revision = await db.groupRevision.create({
          data: {
            groupId: group.id,
            title: `${subject.name}: ${i < 4 ? "первые шаги" : i < 8 ? "практика в группе" : "новый уровень"} · демо ${i + 1}`,
            description: `Синтетическая группа по направлению «${subject.name}». На занятиях участники разбирают примеры, задают вопросы и практикуются вместе.\nЭто демонстрационная карточка, а не предложение реальных услуг.`,
            subjectId: subject.id,
            levelId: i % 4 === 0 ? level.id : adult.id,
            examId: i % 4 === 0 ? exam.id : null,
            format: i % 2 === 0 ? "ONLINE" : "OFFLINE",
            cityId: i % 2 === 0 ? null : city.id,
            venue: i % 2 === 0 ? null : "Демонстрационная учебная аудитория",
            teachingLanguage: i % 3 === 0 ? "Казахский" : "Русский",
            startDate: new Date("2027-01-15T00:00:00Z"),
            monthlyPriceTiyn: BigInt(10000 + i * 1500) * 100n,
            status: "APPROVED",
            approvedAt: now,
            schedule: {
              create: [
                {
                  weekday: (i % 7) + 1,
                  startMinute: i % 3 === 0 ? 600 : i % 3 === 1 ? 900 : 1140,
                  endMinute: i % 3 === 0 ? 660 : i % 3 === 1 ? 960 : 1200,
                },
              ],
            },
          },
        });
        await db.group.update({
          where: { id: group.id },
          data: { publishedRevisionId: revision.id },
        });
      }
      return {
        teacherId: teacher.id,
        subject: subjects[0]!.slug,
        city: city.slug,
      };
    },
    { timeout: 30000 },
  );
}
