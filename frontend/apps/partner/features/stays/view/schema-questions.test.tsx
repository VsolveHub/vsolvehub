import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import { SchemaQuestions } from "./schema-questions";
import { collectSchemaAnswers } from "./stay-form-helpers";

const schema = {
  type: "object",
  required: ["furnishing"],
  properties: {
    parking: { type: "boolean" },
    furnishing: { type: "string", enum: ["Fully furnished", "Semi furnished", "Unfurnished"] },
  },
};

function Questions() {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  return <SchemaQuestions idPrefix="test-property" schema={schema} answers={answers} onChange={setAnswers} />;
}

describe("property facility questions", () => {
  it("asks parking and furnishing with one tap each and keeps the server's values", () => {
    render(withI18n(<Questions />));
    expect(screen.getByRole("radiogroup", { name: "Parking" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Furnishing" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "No" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Furnished" })).toHaveAttribute("value", "Fully furnished");

    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    fireEvent.click(screen.getByRole("radio", { name: "Semi-furnished" }));
    expect(screen.getByRole("radio", { name: "No" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Semi-furnished" })).toHaveAttribute("value", "Semi furnished");
    expect(screen.getByRole("radio", { name: "Semi-furnished" })).toBeChecked();
    expect(collectSchemaAnswers(schema, { parking: "false", furnishing: "Semi furnished" }, (key) => key)).toEqual({
      values: { parking: false, furnishing: "Semi furnished" },
    });
  });

  it("keeps unfamiliar furnishing options published by the server", () => {
    render(withI18n(
      <SchemaQuestions
        idPrefix="future-property"
        schema={{ properties: { furnishing: { type: "string", enum: ["Custom package"] } } }}
        answers={{ furnishing: "Custom package" }}
        onChange={() => {}}
      />,
    ));
    expect(screen.getByRole("radio", { name: "Custom package" })).toBeChecked();
  });

  it("asks the lists the categories publish (up to five answers) as taps", () => {
    render(withI18n(
      <SchemaQuestions
        idPrefix="flat"
        schema={{ properties: { layout: { type: "string", enum: ["1 RK", "1 BHK", "2 BHK", "3 BHK", "4 BHK"] } } }}
        answers={{}}
        onChange={() => {}}
      />,
    ));
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
  });

  it("puts only a very long list behind a dropdown", () => {
    const floors = ["G", "1", "2", "3", "4", "5", "6", "7", "8"];
    render(withI18n(
      <SchemaQuestions
        idPrefix="tower"
        schema={{ properties: { floor: { type: "string", enum: floors } } }}
        answers={{}}
        onChange={() => {}}
      />,
    ));
    expect(screen.getByRole("combobox")).toHaveValue("");
  });
});
