import { useEffect, useState } from "react";

const INQUIRY_STORAGE_KEY = "real-estate-dapp:inquiries";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Form liên hệ agent.
 *
 * Giới hạn hiện tại của dự án: chưa có backend gửi email.
 * - Nếu cấu hình REACT_APP_CONTACT_ENDPOINT: gửi POST JSON tới endpoint đó.
 * - Nếu không: lưu inquiry vào localStorage của trình duyệt và tạo mailto để
 *   người dùng gửi bằng ứng dụng email. Không gửi dữ liệu liên hệ lên IPFS.
 */
function ContactAgentForm({ property, account, onClose }) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    message: property
      ? `Tôi quan tâm đến bất động sản "${property.name}" (token #${property.id}). Vui lòng liên hệ tư vấn.`
      : "",
  });
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sentInquiry, setSentInquiry] = useState(null);
  const [successMessage, setSuccessMessage] = useState("");

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
  };

  const validate = () => {
    if (form.name.trim().length < 2) {
      return "Vui lòng nhập họ tên (ít nhất 2 ký tự).";
    }
    if (!EMAIL_PATTERN.test(form.email.trim())) {
      return "Email không hợp lệ.";
    }
    if (form.phone.trim() && form.phone.replace(/[^\d+]/g, "").length < 8) {
      return "Số điện thoại không hợp lệ.";
    }
    if (form.message.trim().length < 10) {
      return "Vui lòng nhập nội dung liên hệ (ít nhất 10 ký tự).";
    }
    return "";
  };

  const buildMailto = (inquiry) => {
    const agentEmail = process.env.REACT_APP_AGENT_EMAIL || "";
    const subject = `Yêu cầu liên hệ: ${inquiry.propertyName} (token #${inquiry.propertyId})`;
    const body = [
      `Họ tên: ${inquiry.name}`,
      `Email: ${inquiry.email}`,
      `Điện thoại: ${inquiry.phone || "(không cung cấp)"}`,
      `Ví: ${inquiry.account || "(chưa kết nối)"}`,
      `Bất động sản: ${inquiry.propertyName} (token #${inquiry.propertyId})`,
      "",
      inquiry.message,
    ].join("\n");

    return `mailto:${encodeURIComponent(agentEmail)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSending(true);
    setError("");
    setSuccessMessage("");

    const inquiry = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      message: form.message.trim(),
      propertyId: property?.id ?? null,
      propertyName: property?.name ?? "",
      account: account || "",
      createdAt: new Date().toISOString(),
    };

    try {
      const endpoint = process.env.REACT_APP_CONTACT_ENDPOINT;
      if (endpoint) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(inquiry),
        });
        if (!response.ok) {
          throw new Error(
            `Dịch vụ liên hệ trả về lỗi ${response.status}. Vui lòng thử lại.`
          );
        }
        setSuccessMessage(
          "Yêu cầu liên hệ đã được gửi tới agent qua dịch vụ được cấu hình."
        );
      } else {
        // Không có backend: lưu cục bộ để không mất dữ liệu và cho phép gửi email.
        try {
          const existing = JSON.parse(
            window.localStorage.getItem(INQUIRY_STORAGE_KEY) || "[]"
          );
          const list = Array.isArray(existing) ? existing : [];
          list.unshift(inquiry);
          window.localStorage.setItem(
            INQUIRY_STORAGE_KEY,
            JSON.stringify(list.slice(0, 50))
          );
        } catch (storageError) {
          console.warn("Không thể lưu inquiry vào localStorage:", storageError);
        }

        setSuccessMessage(
          "Yêu cầu đã được ghi nhận trên trình duyệt này. Dự án chưa có backend gửi email, hãy bấm “Mở email” để gửi nội dung cho agent bằng ứng dụng email của bạn."
        );
      }

      setSentInquiry(inquiry);
    } catch (submitError) {
      console.error("Lỗi gửi liên hệ:", submitError);
      setError(submitError.message || "Không thể gửi yêu cầu liên hệ.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="contact-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="contact-modal__content">
        <button
          type="button"
          className="contact-modal__close"
          onClick={onClose}
          aria-label="Đóng form liên hệ"
        >
          ×
        </button>

        <h2 id="contact-modal-title">Contact agent</h2>
        <p className="contact-modal__subtitle">
          {property
            ? `${property.name} — token #${property.id}`
            : "Gửi yêu cầu tư vấn"}
        </p>

        {sentInquiry ? (
          <div className="contact-modal__success">
            <p>{successMessage}</p>
            <p>
              <strong>Họ tên:</strong> {sentInquiry.name}
              <br />
              <strong>Email:</strong> {sentInquiry.email}
              <br />
              <strong>Điện thoại:</strong> {sentInquiry.phone || "—"}
            </p>
            <div className="contact-modal__actions">
              {!process.env.REACT_APP_CONTACT_ENDPOINT && (
                <a
                  className="contact-modal__email-link"
                  href={buildMailto(sentInquiry)}
                >
                  Mở email
                </a>
              )}
              <button type="button" onClick={onClose}>
                Đóng
              </button>
            </div>
            {!process.env.REACT_APP_CONTACT_ENDPOINT && (
              <p className="contact-modal__note">
                Giới hạn: chưa có backend lưu trữ/gửi email tự động. Yêu cầu được
                lưu trong localStorage của trình duyệt này và cần gửi qua ứng dụng
                email.
                {!process.env.REACT_APP_AGENT_EMAIL &&
                  " Chưa cấu hình email agent (REACT_APP_AGENT_EMAIL), bạn cần tự nhập người nhận trong ứng dụng email."}
              </p>
            )}
          </div>
        ) : (
          <form className="contact-modal__form" onSubmit={handleSubmit}>
            <label>
              Họ tên *
              <input
                type="text"
                value={form.name}
                onChange={(event) => updateField("name", event.target.value)}
                disabled={sending}
                required
              />
            </label>

            <label>
              Email *
              <input
                type="email"
                value={form.email}
                onChange={(event) => updateField("email", event.target.value)}
                disabled={sending}
                required
              />
            </label>

            <label>
              Số điện thoại
              <input
                type="tel"
                value={form.phone}
                onChange={(event) => updateField("phone", event.target.value)}
                disabled={sending}
              />
            </label>

            <label>
              Nội dung *
              <textarea
                value={form.message}
                onChange={(event) => updateField("message", event.target.value)}
                disabled={sending}
                rows={4}
                required
              />
            </label>

            {error && (
              <p className="contact-modal__error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" disabled={sending}>
              {sending ? "Đang gửi..." : "Gửi yêu cầu"}
            </button>

            <p className="contact-modal__note">
              Không nhập thông tin bí mật (private key, seed phrase). Dữ liệu
              liên hệ không được upload lên IPFS.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

export default ContactAgentForm;
