import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { BusinessPermissions, BusinessRecord } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "SurveyView",
  role: "survey-response",
  itemRole: "survey-question",
  capability: "response-collection",
  useWhen: "A bounded set of questions collects structured feedback.",
  avoidWhen: "The intake creates a formal business record.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Survey",
} as const;
export type SurveyViewAppearance = BatchBAppearance;
export interface SurveyViewActions {
  readonly answerQuestion: {
    readonly questionId: string;
    readonly answer: string;
  };
  readonly submitSurvey: {
    readonly answers: Readonly<Record<string, string>>;
  };
}
export interface SurveyQuestion {
  readonly id: string;
  readonly label: string;
  readonly type?:
    | "text"
    | "email"
    | "rating"
    | "checkbox"
    | "radio"
    | "textarea"
    | "select";
  readonly required?: boolean;
  readonly options?: readonly string[];
}
export interface SurveyViewProps extends BatchBContentProps {
  readonly appearance?: SurveyViewAppearance;
  readonly questions?: readonly SurveyQuestion[];
  readonly permissions: BusinessPermissions<SurveyViewActions>;
  readonly actions?: BatchBActions<SurveyViewActions>;
}
export function SurveyView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  questions,
  permissions,
  actions,
}: SurveyViewProps) {
  const [answers, setAnswers] = useState<Readonly<Record<string, string>>>({});
  const surveyItems =
    questions === undefined
      ? records.map((record) => ({ record, question: undefined }))
      : questions.map((question) => ({
          question,
          record: {
            id: question.id,
            values: { title: question.label, value: "" },
          } satisfies BusinessRecord,
        }));
  const resolvedAnswers = Object.fromEntries(
    surveyItems.map(({ record }) => [
      record.id,
      answers[record.id] ?? String(batchBValue(record, fields)),
    ]),
  );
  const items = surveyItems.map(({ record, question }) => {
    const answer = resolvedAnswers[record.id] ?? "";
    const updateAnswer = (value: string) =>
      setAnswers((current) => ({ ...current, [record.id]: value }));
    const toggleAnswer = (option: string, checked: boolean) => {
      const selected = new Set(
        answer
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      );
      if (checked) selected.add(option);
      else selected.delete(option);
      updateAnswer([...selected].join(", "));
    };
    const control =
      question?.type === "textarea" ? (
        <Textarea
          value={answer}
          required={question.required}
          data-survey-question={record.id}
          onChange={(event) => updateAnswer(event.currentTarget.value)}
        />
      ) : question?.type === "radio" ? (
        <RadioGroup
          value={answer}
          required={question.required}
          data-survey-options={record.id}
          onValueChange={updateAnswer}
        >
          {question.options?.map((option) => (
            <div key={option} className="flex items-center gap-2">
              <RadioGroupItem
                id={`${record.id}-${option}`}
                value={option}
                data-survey-question={record.id}
              />
              <Label htmlFor={`${record.id}-${option}`}>{option}</Label>
            </div>
          ))}
        </RadioGroup>
      ) : question?.type === "checkbox" ? (
        <fieldset data-survey-options={record.id}>
          <legend>{question.label}</legend>
          {question.options?.map((option) => (
            <div key={option} className="flex items-center gap-2">
              <Checkbox
                id={`${record.id}-${option}`}
                value={option}
                checked={answer.split(", ").includes(option)}
                data-survey-question={record.id}
                onCheckedChange={(checked) => toggleAnswer(option, checked === true)}
              />
              <Label htmlFor={`${record.id}-${option}`}>{option}</Label>
            </div>
          ))}
        </fieldset>
      ) : question?.type === "select" ? (
        <Select
          value={answer}
          required={question.required}
          onValueChange={updateAnswer}
        >
          <SelectTrigger data-survey-question={record.id}>
            <SelectValue placeholder={labels.selectPlaceholder ?? "Select"} />
          </SelectTrigger>
          <SelectContent>
            {question.options?.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          type={question?.type === "email" ? "email" : "text"}
          value={answer}
          required={question?.required}
          min={question?.type === "rating" ? 1 : undefined}
          max={question?.type === "rating" ? 5 : undefined}
          inputMode={question?.type === "rating" ? "numeric" : undefined}
          data-survey-question={record.id}
          onChange={(event) => updateAnswer(event.currentTarget.value)}
        />
      );
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.answerQuestion &&
          actions?.custom?.answerQuestion ? (
            <Button
              type="button"
              variant="outline"
              data-action="answer-question"
              onClick={() =>
                actions.custom?.answerQuestion?.({
                  questionId: record.id,
                  answer,
                })
              }
            >
              {labels.answer ?? "Save answer"}
            </Button>
          ) : null
        }
      >
        {control}
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={
        <div>
          {summary}
          {permissions.actions?.submitSurvey &&
          actions?.custom?.submitSurvey ? (
            <Button
              type="button"
              data-action="submit-survey"
              onClick={() =>
                actions.custom?.submitSurvey?.({ answers: resolvedAnswers })
              }
            >
              {labels.submit ?? "Submit survey"}
            </Button>
          ) : null}
        </div>
      }
      items={items}
    />
  );
}
export const surveyViewDescriptor = defineBatchBDescriptor(recipe, [
  "answerQuestion",
  "submitSurvey",
]);
