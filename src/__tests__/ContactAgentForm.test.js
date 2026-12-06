/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import ContactAgentForm from "../components/ContactAgentForm";

const PROPERTY = { id: 3, name: "Luxury Villa" };
const ACCOUNT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const STORAGE_KEY = "real-estate-dapp:inquiries";

const setValue = (element, value) => {
  const proto =
    element.tagName === "TEXTAREA"
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

const render = async (props = {}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onClose = jest.fn();
  await act(async () => {
    root.render(
      <ContactAgentForm
        property={PROPERTY}
        account={ACCOUNT}
        onClose={onClose}
        {...props}
      />
    );
  });
  return {
    container,
    onClose,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

const fill = async (container, { name = "Nguyen Van A", email = "a@example.com", phone = "0901234567" } = {}) => {
  await act(async () => {
    setValue(container.querySelector('input[type="text"]'), name);
    setValue(container.querySelector('input[type="email"]'), email);
    setValue(container.querySelector('input[type="tel"]'), phone);
  });
};

const submit = async (container) => {
  await act(async () => {
    container
      .querySelector("form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

describe("ContactAgentForm", () => {
  const originalEndpoint = process.env.REACT_APP_CONTACT_ENDPOINT;
  const originalAgentEmail = process.env.REACT_APP_AGENT_EMAIL;
  const originalFetch = global.fetch;
  let view;

  beforeEach(() => {
    delete process.env.REACT_APP_CONTACT_ENDPOINT;
    delete process.env.REACT_APP_AGENT_EMAIL;
    window.localStorage.clear();
    global.fetch = jest.fn();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    global.fetch = originalFetch;
    if (originalEndpoint === undefined) delete process.env.REACT_APP_CONTACT_ENDPOINT;
    else process.env.REACT_APP_CONTACT_ENDPOINT = originalEndpoint;
    if (originalAgentEmail === undefined) delete process.env.REACT_APP_AGENT_EMAIL;
    else process.env.REACT_APP_AGENT_EMAIL = originalAgentEmail;
    jest.restoreAllMocks();
  });

  it("điền sẵn nội dung liên quan tới bất động sản", async () => {
    view = await render();
    expect(view.container.querySelector("textarea").value).toContain(
      'bất động sản "Luxury Villa" (token #3)'
    );
  });

  it("báo lỗi khi email không hợp lệ và không lưu gì", async () => {
    view = await render();
    await fill(view.container, { email: "khong-hop-le" });
    await submit(view.container);

    expect(view.container.querySelector('[role="alert"]').textContent).toBe(
      "Email không hợp lệ."
    );
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("không có backend: lưu localStorage và tạo link mailto", async () => {
    process.env.REACT_APP_AGENT_EMAIL = "agent@example.com";
    view = await render();
    await fill(view.container);
    await submit(view.container);

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      name: "Nguyen Van A",
      email: "a@example.com",
      propertyId: 3,
      account: ACCOUNT,
    });
    expect(global.fetch).not.toHaveBeenCalled();

    const link = view.container.querySelector(".contact-modal__email-link");
    expect(link.getAttribute("href")).toMatch(/^mailto:agent%40example\.com\?subject=/);
    expect(view.container.textContent).not.toContain(
      "Chưa cấu hình email agent"
    );
  });

  it("nhắc người dùng khi chưa cấu hình email agent", async () => {
    view = await render();
    await fill(view.container);
    await submit(view.container);

    expect(view.container.textContent).toContain("Chưa cấu hình email agent");
  });

  it("có endpoint: gửi POST JSON và không lưu localStorage", async () => {
    process.env.REACT_APP_CONTACT_ENDPOINT = "https://api.example.com/inquiries";
    global.fetch.mockResolvedValue({ ok: true, status: 200 });
    view = await render();
    await fill(view.container);
    await submit(view.container);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe("https://api.example.com/inquiries");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toMatchObject({
      email: "a@example.com",
      propertyId: 3,
    });
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(view.container.textContent).toContain("đã được gửi tới agent");
    expect(view.container.querySelector(".contact-modal__email-link")).toBeNull();
  });

  it("có endpoint nhưng server lỗi: hiển thị lỗi để thử lại", async () => {
    process.env.REACT_APP_CONTACT_ENDPOINT = "https://api.example.com/inquiries";
    global.fetch.mockResolvedValue({ ok: false, status: 500 });
    view = await render();
    await fill(view.container);
    await submit(view.container);

    expect(view.container.querySelector('[role="alert"]').textContent).toContain(
      "lỗi 500"
    );
    expect(view.container.querySelector("form")).not.toBeNull();
  });

  it("đóng form bằng phím Escape", async () => {
    view = await render();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(view.onClose).toHaveBeenCalledTimes(1);
  });
});
