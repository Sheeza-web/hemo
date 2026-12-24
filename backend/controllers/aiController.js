import { COORDINATION_DISCLAIMER } from "../utils/bloodCompatibility.js";

const MEDICAL_WARNING =
  "Assistant suggestions are rule-based informational aids only and do not constitute medical advice. Always follow qualified physician and hospital blood bank protocols.";

const FAQ_ENTRIES = [
  {
    id: "eligibility",
    keywords: ["eligible", "eligibility", "who can donate", "age", "weight", "criteria"],
    question: "Who is eligible to donate blood?",
    answer:
      "Generally, healthy adults aged 18–65 weighing at least 50 kg may donate whole blood if they have no active infections, fever, or recent major surgery. Final medical screening is always performed by blood bank or hospital staff before donation.",
  },
  {
    id: "interval",
    keywords: ["often", "interval", "how many days", "months", "wait", "again", "next donation"],
    question: "How often can a donor give blood?",
    answer:
      "Whole blood donors typically wait at least 56 days (8 weeks) to 3 months between donations depending on local clinical guidelines and hemoglobin levels.",
  },
  {
    id: "compatibility",
    keywords: ["compatible", "compatibility", "universal", "o-", "ab+", "blood group", "match"],
    question: "How does blood group compatibility work?",
    answer:
      "In red blood cell transfusions, O- is the universal donor and AB+ is the universal recipient. HEMO's matching engine checks compatibility automatically, and hospital blood banks perform laboratory cross-matching before any transfusion.",
  },
  {
    id: "accepted_vs_donated",
    keywords: ["accept", "accepted", "confirm", "confirmed", "status", "respond"],
    question: "Does accepting a request mean the donation is completed?",
    answer:
      "No. Accepting a request schedules coordination only. A donation is marked 'Confirmed' only after hospital staff or the requester confirms completion following in-person medical screening.",
  },
  {
    id: "emergency",
    keywords: ["emergency", "urgent", "critical", "ambulance", "bleeding"],
    question: "What should I do in a life-threatening emergency?",
    answer:
      "Contact your nearest hospital emergency department immediately and call local emergency services. Use HEMO in parallel to coordinate with nearby verified donors and hospital blood banks.",
  },
];

export const classifyRequestText = async (req, res) => {
  const { text } = req.body || {};
  if (!text || !String(text).trim()) {
    return res.status(400).json({
      success: false,
      message: "Please provide request text to analyze.",
    });
  }

  const raw = String(text);
  const lower = raw.toLowerCase();

  // Extract blood group if mentioned
  const bgMatch = raw.toUpperCase().match(/(?:^|\s)(AB|A|B|O)\s*([+-])(?=\s|$|[.,;!?])/);
  const detectedBloodGroup = bgMatch ? `${bgMatch[1]}${bgMatch[2]}` : null;

  // Determine urgency via deterministic clinical keywords
  const criticalKeywords = [
    "critical",
    "icu",
    "accident",
    "trauma",
    "hemorrhage",
    "bleeding",
    "life-threatening",
    "stat",
    "code red",
    "massive",
  ];
  const urgentKeywords = [
    "urgent",
    "surgery",
    "operation",
    "emergency",
    "today",
    "asap",
    "ward",
    "anemia",
    "thalassemia",
  ];

  let suggestedUrgency = "Normal";
  const matchedSignals = [];

  for (const kw of criticalKeywords) {
    if (lower.includes(kw)) {
      suggestedUrgency = "Critical";
      matchedSignals.push(kw);
    }
  }
  if (suggestedUrgency !== "Critical") {
    for (const kw of urgentKeywords) {
      if (lower.includes(kw)) {
        suggestedUrgency = "Urgent";
        matchedSignals.push(kw);
      }
    }
  }

  // Extract unit count if mentioned (e.g. "3 units" or "2 bags")
  const unitMatch = lower.match(/\b([1-9]|10)\s*(unit|units|bag|bags|pint|pints)\b/);
  const suggestedUnits = unitMatch ? Number(unitMatch[1]) : null;

  return res.status(200).json({
    success: true,
    mode: "rule_based_deterministic",
    classification: {
      blood_group: detectedBloodGroup,
      urgency: suggestedUrgency,
      units_needed: suggestedUnits,
      matched_signals: matchedSignals,
    },
    disclaimer: COORDINATION_DISCLAIMER,
    warning: MEDICAL_WARNING,
  });
};

export const listFaqs = async (req, res) => {
  return res.status(200).json({
    success: true,
    faqs: FAQ_ENTRIES.map(({ id, question, answer }) => ({ id, question, answer })),
    warning: MEDICAL_WARNING,
  });
};

export const askFaqAssistant = async (req, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({
      success: false,
      message: "Please enter a question.",
    });
  }

  const lower = String(question).toLowerCase();
  let bestMatch = null;
  let bestScore = 0;

  for (const entry of FAQ_ENTRIES) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = entry;
    }
  }

  if (!bestMatch) {
    return res.status(200).json({
      success: true,
      matched: false,
      answer:
        "I can help with blood donation eligibility, donation intervals, blood group compatibility, HEMO coordination status, and emergency steps. Please select a topic or consult a qualified clinician for medical advice.",
      warning: MEDICAL_WARNING,
    });
  }

  return res.status(200).json({
    success: true,
    matched: true,
    topic: bestMatch.question,
    answer: bestMatch.answer,
    warning: MEDICAL_WARNING,
  });
};
