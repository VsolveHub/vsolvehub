import { DeviceEventEmitter, Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { QuestionInbox } from "./question-inbox";

const mockAnswer = jest.fn();
jest.mock("../queries", () => ({
  useRequirementQuestions: () => ({ data: { questions: [
    { id: "q1", asked_by_role: "VENDOR", asked_at: "2026-12-30T09:30:00Z", question: "Hi", answer: "" },
  ] } }),
  useAnswerQuestion: () => ({ mutate: mockAnswer }),
}));

it("has one way back and a keyboard-aware composer that preserves drafts on failure", async () => {
  const view = await render(<QuestionInbox requirementId="r" />);
  await fireEvent.press(view.getByLabelText(/Open chat with professional/));
  expect(view.queryByLabelText("Close chat")).toBeNull();
  const event = Platform.OS === "ios" ? "keyboardWill" : "keyboardDid";
  await act(() => { DeviceEventEmitter.emit(event + "Show", { endCoordinates: { height: 280 } }); });
  expect(view.getByTestId("chat-window")).toHaveStyle({ paddingBottom: 280 });
  await act(() => { DeviceEventEmitter.emit(event + "Hide"); });
  expect(view.getByTestId("chat-window")).toHaveStyle({ paddingBottom: 0 });
  const input = view.getByPlaceholderText("Type your answer…");
  await fireEvent.changeText(input, "Hello");
  await fireEvent.press(view.getByLabelText("Send message"));
  expect(mockAnswer).toHaveBeenCalledWith({ requirementId: "r", questionId: "q1", answer: "Hello" }, expect.anything());
  expect(view.getByDisplayValue("Hello")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("Back to request"));
  expect(view.queryByDisplayValue("Hello")).toBeNull();
});
