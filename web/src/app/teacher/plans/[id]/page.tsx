import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { activitiesAsText } from "@/lib/ai/planner";
import type { LessonPlanContent } from "@/lib/ai/schemas";
import { formatDate } from "@/lib/utils";
import { Field, Input, LinkButton, PageHeader, Textarea } from "@/components/ui";
import { ActionForm, InlineAction } from "@/components/forms";
import { PrintButton, PrintStyles } from "@/components/ai/print";
import { deletePlan, savePlan } from "../../ai-actions";

function Section({ title, minutes, children }: { title: string; minutes?: number; children: ReactNode }) {
  return (
    <section className="print-block rounded-[var(--radius-card)] border border-ink-200/80 bg-white px-5 py-4 shadow-card">
      <h2 className="flex items-baseline justify-between gap-3 text-[18px] text-ink-950">
        {title}
        {minutes !== undefined && <span className="text-sm font-semibold text-ink-500">{minutes} min</span>}
      </h2>
      <div className="mt-2 text-[15px] leading-relaxed text-ink-800">{children}</div>
    </section>
  );
}

function List({ items, ordered }: { items: string[]; ordered?: boolean }) {
  if (items.length === 0) return <p className="text-ink-400">—</p>;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={`${ordered ? "list-decimal" : "list-disc"} space-y-1 pl-5`}>
      {items.map((s, i) => (
        <li key={i} dir="auto">
          {s}
        </li>
      ))}
    </Tag>
  );
}

/** An AI-drafted lesson plan: read, print, or edit (?edit=1). */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const session = await requireSchoolRole("TEACHER");
  const { id } = await params;
  const { edit } = await searchParams;
  const plan = await db.aiLessonPlan.findFirst({
    where: { id, lesson: { subject: { class: { teachers: { some: { teacherId: session.userId } } } } } },
    include: { lesson: { select: { id: true, title: true, subject: { select: { name: true, class: { select: { id: true, name: true, section: true } } } } } } },
  });
  if (!plan) notFound();
  const p = plan.content as LessonPlanContent;
  const cls = plan.lesson.subject.class;
  const crumbs = [
    { href: "/teacher", label: "My classes" },
    { href: `/teacher/classes/${cls.id}`, label: `${cls.name}${cls.section ? " " + cls.section : ""}` },
    { href: `/teacher/lessons/${plan.lesson.id}`, label: plan.lesson.title },
    { href: `/teacher/lessons/${plan.lesson.id}/ai`, label: "AI studio" },
    { label: "Lesson plan" },
  ];

  if (edit) {
    const ta = (name: string, label: string, value: string[] | string, rows = 4, hint = "One item per line.") => (
      <Field label={label} hint={hint}>
        <Textarea name={name} rows={rows} defaultValue={Array.isArray(value) ? value.join("\n") : value} dir="auto" />
      </Field>
    );
    const mins = (name: string, value: number) => <Input name={name} type="number" min={0} max={240} defaultValue={value} className="mb-7 w-24" aria-label="Minutes" />;
    return (
      <>
        <PageHeader crumbs={crumbs} title="Edit lesson plan" actions={<LinkButton href={`/teacher/plans/${plan.id}`}>Cancel</LinkButton>} />
        <ActionForm action={savePlan} submitLabel="Save plan" resetOnSuccess={false} className="space-y-5 rounded-[var(--radius-card)] border border-ink-200/80 bg-white p-5 shadow-card">
          <input type="hidden" name="planId" value={plan.id} />
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Field label="Title">
              <Input name="title" defaultValue={p.title} required maxLength={200} />
            </Field>
            <Field label="Total minutes">
              <Input name="durationMinutes" type="number" min={0} max={240} defaultValue={p.durationMinutes} />
            </Field>
          </div>
          {ta("objectives", "Objectives", p.objectives)}
          {ta("vocabulary", "Vocabulary", p.vocabulary.map((v) => `${v.word}: ${v.meaning}`), 4, "One word per line, as word: meaning.")}
          {ta("materials", "Materials", p.materials, 3)}
          <div className="flex items-end gap-3">
            <div className="flex-1">{ta("warmUp", "Warm-up steps", p.warmUp.steps, 3)}</div>
            {mins("warmUpMinutes", p.warmUp.minutes)}
          </div>
          <div className="flex items-end gap-3">
            <div className="flex-1">{ta("reading", "Reading together: steps", p.reading.steps, 3)}</div>
            {mins("readingMinutes", p.reading.minutes)}
          </div>
          {ta("questionsToAsk", "Questions to ask while reading", p.reading.questionsToAsk, 3)}
          {ta("activities", "Activities", activitiesAsText(p), 8, "Separate activities with a blank line. First line: Name (minutes), then one step per line.")}
          <div className="flex items-end gap-3">
            <div className="flex-1">{ta("wrapUp", "Wrap-up steps", p.wrapUp.steps, 3)}</div>
            {mins("wrapUpMinutes", p.wrapUp.minutes)}
          </div>
          {ta("assessment", "How you will know", p.assessment, 3)}
          <div className="grid gap-4 sm:grid-cols-2">
            {ta("support", "Extra support", p.differentiation.support, 3)}
            {ta("stretch", "Stretch", p.differentiation.stretch, 3)}
          </div>
          {ta("homeLink", "Idea for home", p.homeLink, 2, "A short idea parents can try.")}
        </ActionForm>
      </>
    );
  }

  return (
    <>
      <PrintStyles />
      <PageHeader
        crumbs={crumbs}
        title={p.title}
        subtitle={`${plan.lesson.subject.name} · ${plan.lesson.title}, pages ${plan.fromPage}–${plan.toPage} · about ${p.durationMinutes} minutes · drafted by AI on ${formatDate(plan.createdAt)}, check before use`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <PrintButton />
            <LinkButton href={`/teacher/plans/${plan.id}?edit=1`}>Edit</LinkButton>
            <InlineAction action={deletePlan} hidden={{ planId: plan.id }} label="Delete" variant="danger" confirm="Delete this lesson plan?" />
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Objectives">
          <List items={p.objectives} />
        </Section>
        <Section title="Vocabulary">
          {p.vocabulary.length === 0 ? (
            <p className="text-ink-400">—</p>
          ) : (
            <dl className="space-y-1">
              {p.vocabulary.map((v, i) => (
                <div key={i} className="flex gap-2">
                  <dt className="font-bold text-ink-950" dir="auto">
                    {v.word}
                  </dt>
                  <dd className="text-ink-700" dir="auto">
                    {v.meaning}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Section>
        <Section title="Materials">
          <List items={p.materials} />
        </Section>
        <Section title="Warm-up" minutes={p.warmUp.minutes}>
          <List items={p.warmUp.steps} ordered />
        </Section>
        <Section title="Reading together" minutes={p.reading.minutes}>
          <List items={p.reading.steps} ordered />
          {p.reading.questionsToAsk.length > 0 && (
            <>
              <p className="mt-3 font-semibold text-ink-900">Questions to ask</p>
              <List items={p.reading.questionsToAsk} />
            </>
          )}
        </Section>
        {p.activities.map((a, i) => (
          <Section key={i} title={`Activity: ${a.name}`} minutes={a.minutes}>
            <List items={a.steps} ordered />
          </Section>
        ))}
        <Section title="Wrap-up" minutes={p.wrapUp.minutes}>
          <List items={p.wrapUp.steps} ordered />
        </Section>
        <Section title="How you will know">
          <List items={p.assessment} />
        </Section>
        <Section title="Extra support">
          <List items={p.differentiation.support} />
        </Section>
        <Section title="Stretch">
          <List items={p.differentiation.stretch} />
        </Section>
        <Section title="Idea for home">
          <p dir="auto">{p.homeLink || "—"}</p>
        </Section>
      </div>
    </>
  );
}
