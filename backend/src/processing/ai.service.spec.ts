import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Groq from "groq-sdk";

import {
  AiService,
  isInLecture,
  isSameQuestion,
  withoutSourcePrefix,
} from "./ai.service.js";

// makes some fake picture files in a temp folder
function makeFrames(count: number) {
  const folder = mkdtempSync(join(tmpdir(), "frames-"));
  const frames = [];
  for (let i = 0; i < count; i++) {
    const path = join(folder, "f" + i + ".jpg");
    writeFileSync(path, "fake picture");
    frames.push({ time: i * 30, path: path });
  }
  return frames;
}

const goodQuestion = {
  question: "Q?",
  options: ["a", "b", "c", "d"],
  correct_index: 1,
  explanation: "x",
  topic: "T",
  rating: 8,
  evidence: "Photosynthesis turns light into sugar",
};

// the lecture text the sample questions quote from
const lecture = [
  { start: 0, end: 5, text: "Today we learn that photosynthesis turns light" },
  { start: 5, end: 9, text: "into sugar, inside the leaves of a plant." },
];

describe("AiService", () => {
  it("sends board pictures in groups of 3", async () => {
    const ai = new AiService();
    const ask = vi.spyOn(ai, "askJson").mockImplementation(async (content) => {
      let count = 0;
      for (let i = 0; i < content.length; i++) {
        if ((content[i] as { type: string }).type === "image_url") {
          count++;
        }
      }

      const pictures = [];
      for (let i = 0; i < count; i++) {
        pictures.push("board " + i);
      }
      return { pictures: pictures };
    });

    const notes = await ai.describeBoard(makeFrames(4));

    // 3 pictures + 1 picture
    expect(ask).toHaveBeenCalledTimes(2);
    expect(notes).toEqual(["board 0", "board 1", "board 2", "board 0"]);
  });

  it("makes one request per part and drops broken questions", async () => {
    const ai = new AiService();
    const broken = {
      question: goodQuestion.question,
      options: ["only", "three", "options"],
      correct_index: goodQuestion.correct_index,
      explanation: goodQuestion.explanation,
      topic: goodQuestion.topic,
      rating: goodQuestion.rating,
      evidence: goodQuestion.evidence,
    };
    const ask = vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [{ name: "T", summary: "s" }],
      slides: [],
      questions: [
        goodQuestion,
        broken,
        goodQuestion,
        goodQuestion,
        goodQuestion,
        goodQuestion,
      ],
    });
    const segments = lecture;

    const material = await ai.makePartMaterial(segments, [], [], ["Plants"], 1);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(material.questions).toHaveLength(5);
    expect(material.questions.every((q) => q.options.length === 4)).toBe(true);

    const prompt = ask.mock.calls[0][0];
    expect(prompt).toContain("photosynthesis");
    // earlier topic names are passed on
    expect(prompt).toContain('["Plants"]');
  });

  it("drops questions rated below 5 and keeps the best rated", async () => {
    const ai = new AiService();
    const weak = { ...goodQuestion, question: "weak", rating: 4 };
    const okay = { ...goodQuestion, question: "okay", rating: 5 };
    const best = { ...goodQuestion, question: "best", rating: 10 };
    vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [weak, okay, goodQuestion, goodQuestion, goodQuestion, best],
    });
    const segments = lecture;

    const material = await ai.makePartMaterial(segments, [], [], [], 1);

    const texts = material.questions.map((q) => q.question);
    expect(texts).toHaveLength(5);
    expect(texts).not.toContain("weak");
    // a rating of exactly 5 is allowed, the best question comes first
    expect(texts).toContain("okay");
    expect(texts[0]).toBe("best");
  });

  it("drops questions whose evidence is not in the lecture", async () => {
    const ai = new AiService();
    const invented = {
      ...goodQuestion,
      question: "invented",
      evidence: "Chlorophyll is stored in the mitochondria",
    };
    const shortQuote = {
      ...goodQuestion,
      question: "short",
      evidence: "sugar",
    };
    const reworded = {
      ...goodQuestion,
      question: "reworded",
      // other capitals, punctuation and the line break between segments
      evidence: "photosynthesis TURNS light, into sugar!",
    };
    vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [
        invented,
        shortQuote,
        reworded,
        goodQuestion,
        goodQuestion,
        goodQuestion,
        goodQuestion,
      ],
    });

    const material = await ai.makePartMaterial(lecture, [], [], [], 1);

    const texts = material.questions.map((q) => q.question);
    expect(texts).toHaveLength(5);
    expect(texts).not.toContain("invented");
    expect(texts).not.toContain("short");
    expect(texts).toContain("reworded");
  });

  it("matches quotes against captions that contain html codes", () => {
    const captions = "I&#39;m going to use green &amp; red pixels here";

    expect(isInLecture("I'm going to use green & red pixels", captions)).toBe(
      true,
    );
    expect(isInLecture("I’m going to use green pixels", captions)).toBe(false);
  });

  it("accepts a quote that skips words with dots, if every piece is real", () => {
    const captions =
      "we add a number like negative ten. That number is called the bias.";

    expect(
      isInLecture(
        "add a number like negative ten ... That number is called the bias",
        captions,
      ),
    ).toBe(true);
    expect(
      isInLecture(
        "add a number like negative ten ... it is made of pure gold",
        captions,
      ),
    ).toBe(false);
  });

  it("fails the part when too few questions are rated 5 or more", async () => {
    const ai = new AiService();
    const weak = { ...goodQuestion, rating: 3 };
    vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [weak, weak, weak, goodQuestion, goodQuestion],
    });
    const segments = lecture;

    const promise = ai.makePartMaterial(segments, [], [], [], 1);

    await expect(promise).rejects.toThrow(/too few/);
  });

  it("asks again and joins the good questions of both answers", async () => {
    const ai = new AiService();
    const named = (text: string) => ({ ...goodQuestion, question: text });
    const invented = {
      ...goodQuestion,
      evidence: "words the teacher never said",
    };
    const ask = vi
      .spyOn(ai, "askJson")
      .mockResolvedValueOnce({
        topics: [],
        slides: [],
        questions: [named("a"), named("b"), named("c"), invented, invented],
      })
      .mockResolvedValueOnce({
        topics: [],
        slides: [],
        // "a" again is not taken twice
        questions: [named("a"), named("d"), named("e"), invented, invented],
      });

    const material = await ai.makePartMaterial(lecture, [], [], [], 1);

    expect(ask).toHaveBeenCalledTimes(2);
    const texts = material.questions.map((q) => q.question).sort();
    expect(texts).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("asks again when the answer breaks the JSON format", async () => {
    const ai = new AiService();
    const broken = new Groq.BadRequestError(
      400,
      { message: "json_validate_failed: expected object, but got string" },
      undefined,
      new Headers(),
    );
    const ask = vi
      .spyOn(ai, "askJson")
      .mockRejectedValueOnce(broken)
      .mockResolvedValueOnce({
        topics: [],
        slides: [],
        questions: [
          goodQuestion,
          goodQuestion,
          goodQuestion,
          goodQuestion,
          goodQuestion,
        ],
      });

    const material = await ai.makePartMaterial(lecture, [], [], [], 1);

    expect(ask).toHaveBeenCalledTimes(2);
    expect(material.questions).toHaveLength(5);
  });

  it("does not ask again for other errors, like the rate limit", async () => {
    const ai = new AiService();
    const limit = new Groq.RateLimitError(
      429,
      { message: "slow down" },
      undefined,
      new Headers(),
    );
    const ask = vi.spyOn(ai, "askJson").mockRejectedValue(limit);

    const promise = ai.makePartMaterial(lecture, [], [], [], 1);

    await expect(promise).rejects.toBe(limit);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("gives up after 3 tries", async () => {
    const ai = new AiService();
    const ask = vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [goodQuestion],
    });

    const promise = ai.makePartMaterial(lecture, [], [], [], 1);

    await expect(promise).rejects.toThrow(/too few/);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("tells the model the other parts' questions and never repeats one", async () => {
    const ai = new AiService();
    const named = (text: string) => ({ ...goodQuestion, question: text });
    const ask = vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [
        named("How many inputs?"),
        named("b"),
        named("c"),
        named("d"),
        named("e"),
        named("f"),
      ],
    });

    const material = await ai.makePartMaterial(lecture, [], [], [], 2, [
      "How many inputs?",
    ]);

    expect(ask.mock.calls[0][0]).toContain('["How many inputs?"]');
    const texts = material.questions.map((q) => q.question);
    expect(texts).toEqual(["b", "c", "d", "e", "f"]);
  });

  it("treats a question with nearly the same words as the same question", () => {
    expect(
      isSameQuestion(
        "Approximately how many weights and biases does this network contain?",
        "Approximately how many weights and biases does the described network contain?",
      ),
    ).toBe(true);
    expect(
      isSameQuestion(
        "What does the sigmoid function do?",
        "What does the bias vector do?",
      ),
    ).toBe(false);
  });

  it("drops a reworded copy of another part's question", async () => {
    const ai = new AiService();
    const named = (text: string) => ({ ...goodQuestion, question: text });
    vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [
        named(
          "Approximately how many weights does the described network contain?",
        ),
        named("b"),
        named("c"),
        named("d"),
        named("e"),
        named("f"),
      ],
    });

    const material = await ai.makePartMaterial(lecture, [], [], [], 3, [
      "Approximately how many weights does this network contain?",
    ]);

    expect(material.questions.map((q) => q.question)).toEqual([
      "b",
      "c",
      "d",
      "e",
      "f",
    ]);
  });

  it("removes 'According to the lecture,' from the start of a question", () => {
    expect(
      withoutSourcePrefix("According to the lecture, what does a neuron hold?"),
    ).toBe("What does a neuron hold?");
    expect(withoutSourcePrefix("In the video: which layer is last?")).toBe(
      "Which layer is last?",
    );
    expect(
      withoutSourcePrefix(
        "Which two operations does linear algebra revolve around, according to the lecture?",
      ),
    ).toBe("Which two operations does linear algebra revolve around?");
    // without a comma it is part of the question, so it stays
    expect(withoutSourcePrefix("What is drawn in the video?")).toBe(
      "What is drawn in the video?",
    );
    // a normal question is left alone
    expect(
      withoutSourcePrefix("In the network, how many layers are there?"),
    ).toBe("In the network, how many layers are there?");
  });

  it("fails the part when fewer than 5 good questions come back", async () => {
    const ai = new AiService();
    vi.spyOn(ai, "askJson").mockResolvedValue({
      topics: [],
      slides: [],
      questions: [goodQuestion],
    });
    const segments = lecture;

    const promise = ai.makePartMaterial(segments, [], [], [], 2);

    await expect(promise).rejects.toThrow(/too few/);
  });
});
