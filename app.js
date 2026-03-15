/* ── Canadian Mortgage Calculator Engine ── */
(function () {
  "use strict";

  // ── DOM refs ──
  const form = document.getElementById("mortgage-form");
  const homePriceInput = document.getElementById("home-price");
  const downPaymentInput = document.getElementById("down-payment");
  const dpModeSelect = document.getElementById("dp-mode");
  const dpPrefix = document.getElementById("dp-prefix");
  const dpHelper = document.getElementById("dp-helper");
  const interestRateInput = document.getElementById("interest-rate");
  const amortizationSelect = document.getElementById("amortization");
  const frequencySelect = document.getElementById("frequency");
  const errorBox = document.getElementById("error-box");
  const resultsSection = document.getElementById("results");

  // ── Formatting helpers ──
  const CAD = (n) =>
    "$" +
    Number(n)
      .toFixed(2)
      .replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  function parseNum(str) {
    return parseFloat(String(str).replace(/[^0-9.\-]/g, "")) || 0;
  }

  function formatInput(input) {
    const raw = input.value.replace(/[^0-9.]/g, "");
    const parts = raw.split(".");
    if (parts[0]) {
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }
    input.value = parts.join(".");
  }

  // Live formatting for currency inputs
  homePriceInput.addEventListener("input", () => formatInput(homePriceInput));
  downPaymentInput.addEventListener("input", () => {
    if (dpModeSelect.value === "dollar") formatInput(downPaymentInput);
  });

  // Toggle down-payment mode
  dpModeSelect.addEventListener("change", () => {
    const isPercent = dpModeSelect.value === "percent";
    dpPrefix.textContent = isPercent ? "%" : "$";
    downPaymentInput.placeholder = isPercent ? "5" : "25,000";
    downPaymentInput.value = "";
  });

  // ── CMHC insurance rates (2024 rules) ──
  function getCMHCRate(ltv) {
    // ltv = loan-to-value ratio as a decimal (e.g., 0.95)
    if (ltv <= 0.8) return 0; // 20%+ down, no insurance
    if (ltv <= 0.85) return 0.028; // 15-19.99% down
    if (ltv <= 0.9) return 0.031; // 10-14.99% down
    return 0.04; // 5-9.99% down
  }

  // ── Minimum down payment ──
  function minimumDownPayment(price) {
    if (price <= 500000) return price * 0.05;
    return 500000 * 0.05 + (price - 500000) * 0.1;
  }

  // ── Stress test qualifying rate ──
  function stressTestRate(contractRate) {
    return Math.max(contractRate + 2, 5.25);
  }

  // ── Payment frequencies ──
  // Returns { paymentsPerYear, paymentAmount }
  function calcPayment(principal, annualRate, amortYears, frequency) {
    const monthlyRate = annualRate / 12;
    const totalMonths = amortYears * 12;

    // Monthly payment (standard formula)
    const monthlyPayment =
      (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -totalMonths));

    switch (frequency) {
      case "monthly":
        return { paymentsPerYear: 12, paymentAmount: monthlyPayment };
      case "biweekly":
        // Annual cost / 26
        return {
          paymentsPerYear: 26,
          paymentAmount: (monthlyPayment * 12) / 26,
        };
      case "weekly":
        return {
          paymentsPerYear: 52,
          paymentAmount: (monthlyPayment * 12) / 52,
        };
      case "accelerated-biweekly":
        // Half of monthly payment, paid 26 times (effectively ~13 monthly payments/yr)
        return { paymentsPerYear: 26, paymentAmount: monthlyPayment / 2 };
      default:
        return { paymentsPerYear: 12, paymentAmount: monthlyPayment };
    }
  }

  // ── Amortization schedule (year-by-year) ──
  function buildAmortization(principal, annualRate, paymentsPerYear, paymentAmount, amortYears) {
    const periodicRate = annualRate / paymentsPerYear;
    let balance = principal;
    const schedule = [];
    const totalPayments = paymentsPerYear * amortYears;

    let yearPrincipal = 0;
    let yearInterest = 0;

    for (let i = 1; i <= totalPayments; i++) {
      const interestPortion = balance * periodicRate;
      let principalPortion = paymentAmount - interestPortion;

      // Last payment adjustment
      if (principalPortion > balance) principalPortion = balance;

      balance -= principalPortion;
      if (balance < 0) balance = 0;

      yearPrincipal += principalPortion;
      yearInterest += interestPortion;

      if (i % paymentsPerYear === 0 || i === totalPayments || balance === 0) {
        schedule.push({
          year: Math.ceil(i / paymentsPerYear),
          principalPaid: yearPrincipal,
          interestPaid: yearInterest,
          remainingBalance: balance,
        });
        yearPrincipal = 0;
        yearInterest = 0;
        if (balance === 0) break;
      }
    }
    return schedule;
  }

  // ── Show / hide helpers ──
  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.classList.remove("hidden");
    resultsSection.classList.add("hidden");
  }

  function hideError() {
    errorBox.classList.add("hidden");
  }

  // ── Frequency label ──
  function freqLabel(freq) {
    switch (freq) {
      case "monthly":
        return "Monthly Payment";
      case "biweekly":
      case "accelerated-biweekly":
        return "Biweekly Payment";
      case "weekly":
        return "Weekly Payment";
      default:
        return "Payment";
    }
  }

  // ── Main calculation ──
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    hideError();

    const homePrice = parseNum(homePriceInput.value);
    const rate = parseNum(interestRateInput.value);
    const amortYears = parseInt(amortizationSelect.value, 10);
    const frequency = frequencySelect.value;

    // Down payment
    let downPayment;
    if (dpModeSelect.value === "percent") {
      const pct = parseNum(downPaymentInput.value);
      downPayment = homePrice * (pct / 100);
    } else {
      downPayment = parseNum(downPaymentInput.value);
    }

    // ── Validation ──
    if (homePrice <= 0) return showError("Please enter a valid home price.");
    if (downPayment <= 0) return showError("Please enter a valid down payment.");
    if (rate <= 0 || rate > 25) return showError("Please enter a valid interest rate (0-25%).");

    const minDP = minimumDownPayment(homePrice);
    if (downPayment < minDP - 0.01) {
      return showError(
        `Minimum down payment for a ${CAD(homePrice)} home is ${CAD(minDP)} ` +
          `(5% on the first $500K + 10% on the remainder).`
      );
    }

    if (downPayment >= homePrice) {
      return showError("Down payment must be less than the home price.");
    }

    // ── CMHC insurance ──
    const loanAmount = homePrice - downPayment;
    const ltv = loanAmount / homePrice;
    let cmhcPremium = 0;

    if (ltv > 0.8) {
      if (homePrice > 1500000) {
        return showError(
          "CMHC insurance is not available for homes over $1,500,000. A minimum 20% down payment is required."
        );
      }
      cmhcPremium = loanAmount * getCMHCRate(ltv);
    }

    // Insured amortization max 25 years
    if (cmhcPremium > 0 && amortYears > 25) {
      return showError(
        "Insured mortgages (less than 20% down) cannot exceed a 25-year amortization."
      );
    }

    const totalMortgage = loanAmount + cmhcPremium;
    const annualRate = rate / 100;

    // ── Payment ──
    const { paymentsPerYear, paymentAmount } = calcPayment(
      totalMortgage,
      annualRate,
      amortYears,
      frequency
    );

    // ── Amortization schedule ──
    const schedule = buildAmortization(
      totalMortgage,
      annualRate,
      paymentsPerYear,
      paymentAmount,
      amortYears
    );

    const totalPaid = schedule.reduce((s, r) => s + r.principalPaid + r.interestPaid, 0);
    const totalInterest = totalPaid - totalMortgage;
    const totalCost = totalPaid + downPayment;

    // ── Stress test ──
    const stress = stressTestRate(rate);

    // ── Render results ──
    document.getElementById("res-cmhc").textContent = CAD(cmhcPremium);
    document.getElementById("res-mortgage").textContent = CAD(totalMortgage);
    document.getElementById("res-payment-label").textContent = freqLabel(frequency);
    document.getElementById("res-payment").textContent = CAD(paymentAmount);
    document.getElementById("res-interest").textContent = CAD(totalInterest);
    document.getElementById("res-total").textContent = CAD(totalCost);
    document.getElementById("res-stress").textContent = stress.toFixed(2) + "%";

    // ── Render amortization table ──
    const tbody = document.querySelector("#amort-table tbody");
    tbody.innerHTML = "";
    schedule.forEach((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td>${row.year}</td>` +
        `<td>${CAD(row.principalPaid)}</td>` +
        `<td>${CAD(row.interestPaid)}</td>` +
        `<td>${CAD(row.remainingBalance)}</td>`;
      tbody.appendChild(tr);
    });

    // ── Show helper text ──
    const dpPct = ((downPayment / homePrice) * 100).toFixed(1);
    dpHelper.textContent = `${CAD(downPayment)} (${dpPct}% of home price)`;

    resultsSection.classList.remove("hidden");
    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  });
})();
