import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import { PageTitle } from "../components/CommonUI.jsx";

export function AssistantPage() {
  const [faqs, setFaqs] = useState([]);
  const [question, setQuestion] = useState("");
  const [faqReply, setFaqReply] = useState(null);
  const [sampleText, setSampleText] = useState("");
  const [classification, setClassification] = useState(null);
  const [warning, setWarning] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    apiRequest("/api/ai/faqs")
      .then((data) => {
        setFaqs(data.faqs || []);
        setWarning(data.warning || "");
      })
      .catch(() => {});
  }, []);

  const handleAsk = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    try {
      const data = await apiRequest("/api/ai/faq", {
        method: "POST",
        body: { question },
      });
      setFaqReply(data);
    } catch (err) {
      setErrorMsg(err.message || "Could not process question.");
    }
  };

  const handleClassify = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    try {
      const data = await apiRequest("/api/ai/classify-request", {
        method: "POST",
        body: { text: sampleText },
      });
      setClassification(data.classification);
    } catch (err) {
      setErrorMsg(err.message || "Could not classify request text.");
    }
  };

  return (
    <>
      <PageTitle
        title="HEMO Rule-Based Assistant"
        subtitle="Deterministic FAQ helper and clinical request-note classifier"
      />

      {warning && (
        <div className="location-callout" style={{ marginTop: 0 }}>
          <span>⚠</span>
          <div>
            <strong>Medical Safety Notice</strong>
            <span>
              {warning}{" "}
              {import.meta.env.VITE_EMERGENCY_NUMBER
                ? `Local emergency contact: ${import.meta.env.VITE_EMERGENCY_NUMBER}.`
                : "In a life-threatening emergency, contact your local emergency medical services immediately."}
            </span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ background: "#ffe5e8", color: "#c8172c", padding: "10px 14px", borderRadius: "10px", marginBottom: "14px", fontSize: "13px" }}>
          ⚠ {errorMsg}
        </div>
      )}

      <div className="content-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Donation FAQ Assistant</h2>
              <p>Ask about eligibility, intervals, compatibility, or coordination</p>
            </div>
          </div>
          <form onSubmit={handleAsk} style={{ display: "flex", gap: "8px", marginBottom: "14px" }}>
            <input
              required
              style={{ flex: 1, border: "1px solid #ead6da", borderRadius: "10px", padding: "10px 12px" }}
              placeholder="e.g. Who is eligible to donate blood?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button className="primary-btn small">Ask</button>
          </form>

          {faqReply && (
            <div style={{ padding: "14px", borderRadius: "12px", background: "#fff6f7", border: "1px solid #f0d7dc", marginBottom: "14px" }}>
              {faqReply.topic && <strong style={{ display: "block", marginBottom: "4px" }}>{faqReply.topic}</strong>}
              <p style={{ margin: 0, fontSize: "13px", color: "#526071", lineHeight: 1.5 }}>{faqReply.answer}</p>
            </div>
          )}

          <div>
            {faqs.map((f) => (
              <div key={f.id} className="detail-row" style={{ flexDirection: "column", gap: "4px" }}>
                <button
                  type="button"
                  className="text-btn"
                  style={{ textAlign: "left", padding: 0 }}
                  onClick={() => {
                    setQuestion(f.question);
                    setFaqReply({ topic: f.question, answer: f.answer });
                  }}
                >
                  {f.question}
                </button>
                <span style={{ fontSize: "12px", color: "#687487" }}>{f.answer}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Request Text Classifier</h2>
              <p>Extract blood group, urgency, and units from clinical notes</p>
            </div>
          </div>
          <form onSubmit={handleClassify}>
            <textarea
              required
              style={{
                width: "100%",
                minHeight: "100px",
                border: "1px solid #ead6da",
                borderRadius: "10px",
                padding: "10px 12px",
                marginBottom: "10px",
              }}
              placeholder="e.g. Patient in ICU bleeding after accident, needs 3 units of O- blood urgently."
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
            />
            <button className="primary-btn small">Analyze Text</button>
          </form>

          {classification && (
            <div style={{ marginTop: "14px", padding: "14px", borderRadius: "12px", background: "#fcf8fa", border: "1px solid #f0e0e3" }}>
              <div className="detail-row">
                <span>Detected Blood Group</span>
                <strong>{classification.blood_group || "Not specified"}</strong>
              </div>
              <div className="detail-row">
                <span>Suggested Urgency</span>
                <strong>{classification.urgency}</strong>
              </div>
              <div className="detail-row" style={{ borderBottom: 0 }}>
                <span>Detected Units</span>
                <strong>{classification.units_needed ?? "Not specified"}</strong>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
