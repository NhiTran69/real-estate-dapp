/**
 * Thanh tiến trình 5 bước của luồng mua bán qua Escrow (học từ Propy).
 * Bước 3 (kiểm định) và 4 (seller duyệt) có thể xảy ra theo thứ tự bất kỳ
 * trên contract nên mỗi bước được đánh dấu độc lập.
 */
function EscrowStepper({ escrowData }) {
  const depositReached =
    escrowData.saleCompleted ||
    (escrowData.listed &&
      escrowData.buyerDeposit.gte(escrowData.escrowAmountWei) &&
      !escrowData.buyerDeposit.isZero());

  const steps = [
    { label: "Niêm yết", done: escrowData.listed || escrowData.saleCompleted },
    { label: "Đặt cọc", done: depositReached },
    {
      label: "Kiểm định",
      done: escrowData.saleCompleted || escrowData.inspectionPassed,
    },
    {
      label: "Seller duyệt",
      done: escrowData.saleCompleted || escrowData.sellerApproved,
    },
    { label: "Hoàn tất", done: escrowData.saleCompleted },
  ];
  const currentIndex = steps.findIndex((step) => !step.done);

  return (
    <ol className="escrow-stepper" aria-label="Tiến trình giao dịch">
      {steps.map((step, index) => {
        const state = step.done
          ? "done"
          : index === currentIndex
            ? "current"
            : "todo";
        return (
          <li
            key={step.label}
            className={`escrow-stepper__step escrow-stepper__step--${state}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="escrow-stepper__index">
              {step.done ? "✓" : index + 1}
            </span>
            <span className="escrow-stepper__label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default EscrowStepper;
