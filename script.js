const menuLinks = document.querySelectorAll(".menu-link");
const views = document.querySelectorAll(".view");
const feesForm = document.querySelector("#fees-add-form");
const feesStudentIdInput = document.querySelector("#fees-student-id");
const feeTermSelect = document.querySelector("#fees-term");
const feeAmountInput = document.querySelector("#fees-amount");
const feeDateInput = document.querySelector("#fees-date");
const feeReceiptInput = document.querySelector("#fees-receipt-number");
const feeSaveButton = document.querySelector("#save-fee-btn");
const feesStatus = document.querySelector("#fees-status");
let lastSavedStudentId = "";
let lastSavedTrainerId = "";
let lastSavedStaffId = "";

function showView(viewId) {
  views.forEach((view) => {
    view.classList.toggle("active", view.id === viewId);
  });

  menuLinks.forEach((link) => {
    link.classList.toggle("active", link.dataset.view === viewId);
  });

  if (viewId === "show-student") {
    document.dispatchEvent(new CustomEvent("show-student-view-opened"));
  }

  if (viewId === "certificate") {
    document.dispatchEvent(new CustomEvent("certificate-view-opened"));
  }

  if (viewId === "welcome") {
    document.dispatchEvent(new CustomEvent("dashboard-view-opened"));
  }

  if (viewId === "balance-fees") {
    document.dispatchEvent(new CustomEvent("course-fee-plans-view-opened"));
  }
}

function getTodayDateValue() {
  return new Date().toISOString().split("T")[0];
}

async function loadNextReceiptNumber() {
  if (!feeReceiptInput) {
    return;
  }

  try {
    feeReceiptInput.value = await fetchNextReceiptNumberValue();
  } catch (error) {
    console.error(error);
    feeReceiptInput.value = "";
  }
}

async function fetchNextReceiptNumberValue() {
  const response = await fetch("/api/fees/next-receipt");
  if (!response.ok) {
    throw new Error("Unable to generate receipt number.");
  }

  const data = await response.json();
  return data.receipt_number || "";
}

const COURSE_DATALIST_ID = "course-options";
const COURSE_SELECT_IDS = [
  "student-course",
  "modify-student-course",
  "dashboard-filter-course",
  "modify-student-search-course",
  "delete-student-search-course",
  "student-add-fees-search-course",
  "student-modify-fees-search-course",
  "fees-add-search-course",
  "fees-modify-search-course",
  "fees-balance-search-course",
  "fees-complete-search-course",
  "fees-pending-search-course",
  "filter-student-course",
  "student-full-filter-course",
  "certificate-filter-course",
  "trainer-modify-search-specialization",
  "trainer-delete-search-specialization",
  "trainer-filter-specialization",
  "trainer-salary-search-specialization",
];
let cachedCoursePlans = [];

const normalizeCourseKey = (value) => String(value || "").trim().toLowerCase();

const parseAmount = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
};

const updateCourseDatalist = (coursePlans) => {
  const datalist = document.querySelector(`#${COURSE_DATALIST_ID}`);
  if (!datalist) {
    return;
  }
  datalist.innerHTML = "";
  const seenCourses = new Set();
  coursePlans.forEach((course) => {
    const name = String(course.course_name || "").trim();
    const normalizedName = normalizeCourseKey(name);
    if (!name || seenCourses.has(normalizedName)) {
      return;
    }
    seenCourses.add(normalizedName);
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    datalist.appendChild(option);
  });
};

const setCourseSelectValue = (selectElement, courseName) => {
  if (!(selectElement instanceof HTMLSelectElement)) {
    return;
  }

  const desiredValue = String(courseName || "").trim();
  if (!desiredValue) {
    selectElement.value = "";
    return;
  }

  const normalizedDesired = normalizeCourseKey(desiredValue);
  const matchedOption = Array.from(selectElement.options).find(
    (option) => normalizeCourseKey(option.value) === normalizedDesired,
  );

  if (matchedOption) {
    selectElement.value = matchedOption.value;
    return;
  }

  const fallbackOption = new Option(desiredValue, desiredValue);
  selectElement.add(fallbackOption);
  selectElement.value = desiredValue;
};

const updateCourseSelectOptions = (coursePlans) => {
  COURSE_SELECT_IDS.forEach((selectId) => {
    const selectElement = document.querySelector(`#${selectId}`);
    if (!(selectElement instanceof HTMLSelectElement)) {
      return;
    }

    const currentValue = String(selectElement.value || "").trim();
    let defaultLabel = "Select course";
    if (selectId.includes("specialization")) {
      defaultLabel = (selectId.includes("search") || selectId === "trainer-filter-specialization")
        ? "Specialization"
        : "Select specialization";
    } else if (
      selectId.includes("search-course")
      || selectId === "dashboard-filter-course"
      || selectId === "filter-student-course"
      || selectId === "certificate-filter-course"
    ) {
      defaultLabel = "Course";
    }
    selectElement.innerHTML = `<option value="">${defaultLabel}</option>`;

    const seenCourses = new Set();
    coursePlans.forEach((course) => {
      const name = String(course.course_name || "").trim();
      const normalizedName = normalizeCourseKey(name);
      if (!name || seenCourses.has(normalizedName)) {
        return;
      }
      seenCourses.add(normalizedName);
      selectElement.add(new Option(name, name));
    });

    if (currentValue) {
      setCourseSelectValue(selectElement, currentValue);
    }
  });
};

const applyCourseDatalistToInputs = () => {
  const selectors = [
    "#course-plan-name",
  ];
  selectors.forEach((selector) => {
    const input = document.querySelector(selector);
    if (input) {
      input.setAttribute("list", COURSE_DATALIST_ID);
    }
  });
};

const findCoursePlanByName = (courseName) => {
  const normalized = normalizeCourseKey(courseName);
  if (!normalized) {
    return null;
  }
  return cachedCoursePlans.find((course) => normalizeCourseKey(course.course_name) === normalized) || null;
};

const fetchCoursePlans = async () => {
  const response = await fetch("/api/courses");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Failed to load course plans.");
  }
  return Array.isArray(data.courses) ? data.courses : [];
};

const refreshCoursePlans = async () => {
  try {
    cachedCoursePlans = await fetchCoursePlans();
    updateCourseDatalist(cachedCoursePlans);
    updateCourseSelectOptions(cachedCoursePlans);
    document.dispatchEvent(new CustomEvent("course-plans-updated", { detail: { courses: cachedCoursePlans } }));
    return cachedCoursePlans;
  } catch (error) {
    console.error(error);
    return cachedCoursePlans;
  }
};

menuLinks.forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showView(link.dataset.view);
  });
});

applyCourseDatalistToInputs();
refreshCoursePlans();

const dashboardFiltersForm = document.querySelector("#dashboard-filters");
if (dashboardFiltersForm) {
  const REQUIRED_FEE_TERMS = [1, 2, 3, 4];
  const dashboardCourseFilter = document.querySelector("#dashboard-filter-course");
  const dashboardMonthFilter = document.querySelector("#dashboard-filter-month");
  const dashboardTermFilter = document.querySelector("#dashboard-filter-term");
  const dashboardYearFilter = document.querySelector("#dashboard-filter-year");
  const dashboardSearchButton = document.querySelector("#dashboard-search-btn");
  const dashboardResetButton = document.querySelector("#dashboard-reset-btn");
  const dashboardStatus = document.querySelector("#dashboard-status");
  const dashboardTotalStudents = document.querySelector("#dashboard-total-students");
  const dashboardTotalFeesPaid = document.querySelector("#dashboard-total-fees-paid");
  const dashboardCoursesJoined = document.querySelector("#dashboard-courses-joined");
  const dashboardCourseCompleted = document.querySelector("#dashboard-course-completed");
  const dashboardPendingFees = document.querySelector("#dashboard-pending-fees");

  const populateDashboardYearOptions = () => {
    if (!dashboardYearFilter) {
      return;
    }

    const selectedValue = String(dashboardYearFilter.value || "");
    const currentYear = new Date().getFullYear();
    const startYear = currentYear;
    const endYear = currentYear - 20;

    dashboardYearFilter.innerHTML = '<option value="">Year</option>';
    for (let year = startYear; year >= endYear; year -= 1) {
      const option = new Option(String(year), String(year));
      dashboardYearFilter.add(option);
    }

    if (selectedValue) {
      dashboardYearFilter.value = selectedValue;
    }
  };

  const setDashboardStatus = (message, state = "") => {
    if (!dashboardStatus) {
      return;
    }
    dashboardStatus.textContent = message;
    dashboardStatus.classList.remove("success", "error");
    if (state) {
      dashboardStatus.classList.add(state);
    }
  };

  const setDashboardLoadingState = (isLoading) => {
    if (!dashboardSearchButton) {
      return;
    }
    dashboardSearchButton.disabled = isLoading;
    dashboardSearchButton.textContent = isLoading ? "Searching..." : "Search";
  };

  const formatCount = (value) => {
    const safeValue = Number.isFinite(Number(value)) ? Number(value) : 0;
    return safeValue.toLocaleString("en-IN", { maximumFractionDigits: 0 });
  };

  const formatAmount = (value) => {
    const safeValue = Number.isFinite(Number(value)) ? Number(value) : 0;
    return safeValue.toLocaleString("en-IN", {
      maximumFractionDigits: 0,
    });
  };

  const setMetricValues = ({
    totalStudents = 0,
    totalFeesPaid = 0,
    coursesJoined = 0,
    courseCompleted = 0,
    pendingFees = 0,
  }) => {
    if (dashboardTotalStudents) {
      dashboardTotalStudents.textContent = formatCount(totalStudents);
    }
    if (dashboardTotalFeesPaid) {
      dashboardTotalFeesPaid.textContent = formatAmount(totalFeesPaid);
    }
    if (dashboardCoursesJoined) {
      dashboardCoursesJoined.textContent = formatCount(coursesJoined);
    }
    if (dashboardCourseCompleted) {
      dashboardCourseCompleted.textContent = formatCount(courseCompleted);
    }
    if (dashboardPendingFees) {
      dashboardPendingFees.textContent = formatAmount(pendingFees);
    }
  };

  const getPaidAmount = (student) => {
    const paidFromField = Number(student?.fees_paid);
    const paidFromRecords = Number(student?.fees_paid_from_records);
    const paidCandidates = [paidFromField, paidFromRecords].filter(
      (amount) => Number.isFinite(amount) && amount >= 0,
    );
    if (!paidCandidates.length) {
      return 0;
    }
    return Math.max(...paidCandidates);
  };

  const getBalanceAmount = (student) => {
    const totalFees = Number(student?.effective_total_fees ?? student?.course_total_fees ?? student?.total_fees);
    const safeTotal = Number.isFinite(totalFees) && totalFees > 0 ? totalFees : 0;
    return Math.max(safeTotal - getPaidAmount(student), 0);
  };

  const hasCompletedCourse = (student) => {
    const paidTerms = new Set(
      (Array.isArray(student?.fees) ? student.fees : [])
        .map((fee) => Number(fee?.term))
        .filter((term) => REQUIRED_FEE_TERMS.includes(term)),
    );
    return paidTerms.size === REQUIRED_FEE_TERMS.length || getBalanceAmount(student) <= 0.009;
  };

  const hasPaidTerm = (student, selectedTerm) => {
    const term = Number(selectedTerm);
    if (!REQUIRED_FEE_TERMS.includes(term)) {
      return true;
    }
    const fees = Array.isArray(student?.fees) ? student.fees : [];
    return fees.some((fee) => Number(fee?.term) === term);
  };

  const fetchStudentsForDashboard = async () => {
    const params = new URLSearchParams();
    const course = String(dashboardCourseFilter?.value || "").trim();
    const joinMonth = String(dashboardMonthFilter?.value || "").trim();
    const term = String(dashboardTermFilter?.value || "").trim();
    const joinYear = String(dashboardYearFilter?.value || "").trim();

    if (course) {
      params.set("course", course);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    const query = params.toString();
    const response = await fetch(`/api/students${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to load dashboard data.");
    }

    const students = Array.isArray(data.students) ? data.students : [];
    if (!term) {
      return students;
    }
    return students.filter((student) => hasPaidTerm(student, term));
  };

  const loadDashboardMetrics = async () => {
    setDashboardLoadingState(true);
    setDashboardStatus("Loading dashboard summary...");

    try {
      const students = await fetchStudentsForDashboard();
      const totalStudents = students.length;
      const totalFeesPaid = students.reduce((sum, student) => sum + getPaidAmount(student), 0);
      const coursesJoined = new Set(
        students
          .map((student) => String(student.course || "").trim().toLowerCase())
          .filter(Boolean),
      ).size;
      const courseCompleted = students.filter((student) => hasCompletedCourse(student)).length;
      const pendingFees = students.reduce((sum, student) => sum + getBalanceAmount(student), 0);

      setMetricValues({
        totalStudents,
        totalFeesPaid,
        coursesJoined,
        courseCompleted,
        pendingFees,
      });

      setDashboardStatus(`Showing summary for ${totalStudents} student(s).`, "success");
    } catch (error) {
      setMetricValues({});
      setDashboardStatus(error.message || "Failed to load dashboard summary.", "error");
    } finally {
      setDashboardLoadingState(false);
    }
  };

  dashboardFiltersForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadDashboardMetrics();
  });

  dashboardResetButton?.addEventListener("click", async () => {
    dashboardFiltersForm.reset();
    await loadDashboardMetrics();
  });

  document.addEventListener("dashboard-view-opened", () => {
    loadDashboardMetrics();
  });

  populateDashboardYearOptions();
  loadDashboardMetrics();
}

const studentForm = document.querySelector(".student-form");
if (studentForm) {
  const studentIdInput = document.querySelector("#student-id");
  const studentNameInput = document.querySelector("#student-name");
  const studentEmailInput = document.querySelector("#student-email");
  const studentPhoneInput = document.querySelector("#student-phone");
  const studentCourseInput = document.querySelector("#student-course");
  const studentDurationInput = document.querySelector("#student-duration");
  const studentTimingsInput = document.querySelector("#student-timings");
  const studentQualificationInput = document.querySelector("#student-qualification");
  const studentQualificationOtherWrap = document.querySelector("#student-qualification-other-wrap");
  const studentQualificationOtherInput = document.querySelector("#student-qualification-other");
  const studentModeInput = document.querySelector("#student-mode");
  const studentTotalFeesInput = document.querySelector("#student-total-fees");
  const studentFeesPaidInput = document.querySelector("#student-fees-paid");
  const studentTermFeesInput = document.querySelector("#student-term-fees");
  const studentNumberOfTermsInput = document.querySelector("#student-number-of-terms");
  const studentAddressInput = document.querySelector("#student-address");
  const saveButton = studentForm.querySelector('button[type="submit"]');
  const studentQuickButtons = document.querySelectorAll(".student-quick-btn");
  const studentQuickStatus = document.querySelector("#student-quick-status");
  const studentActionAddButton = document.querySelector("#student-action-add");
  const studentActionModifyButton = document.querySelector("#student-action-modify");
  const studentActionDeleteButton = document.querySelector("#student-action-delete");
  const studentActionShowButton = document.querySelector("#student-action-show");
  const studentActionFullDetailsButton = document.querySelector("#student-action-full-details");
  const studentActionAddFeesButton = document.querySelector("#student-action-add-fees");
  const studentActionModifyFeesButton = document.querySelector("#student-action-modify-fees");
  const studentActionPanels = document.querySelectorAll(".student-action-panel");
  const studentModifyForm = document.querySelector("#student-modify-form");
  const modifyStudentIdInput = document.querySelector("#modify-student-id");
  const modifyStudentLoadButton = document.querySelector("#modify-student-load");
  const modifyStudentNameInput = document.querySelector("#modify-student-name");
  const modifyStudentEmailInput = document.querySelector("#modify-student-email");
  const modifyStudentPhoneInput = document.querySelector("#modify-student-phone");
  const modifyStudentCourseInput = document.querySelector("#modify-student-course");
  const modifyStudentDurationInput = document.querySelector("#modify-student-duration");
  const modifyStudentTimingsInput = document.querySelector("#modify-student-timings");
  const modifyStudentQualificationInput = document.querySelector("#modify-student-qualification");
  const modifyStudentQualificationOtherWrap = document.querySelector("#modify-student-qualification-other-wrap");
  const modifyStudentQualificationOtherInput = document.querySelector("#modify-student-qualification-other");
  const modifyStudentModeInput = document.querySelector("#modify-student-mode");
  const modifyStudentTotalFeesInput = document.querySelector("#modify-student-total-fees");
  const modifyStudentFeesPaidInput = document.querySelector("#modify-student-fees-paid");
  const modifyStudentTermFeesInput = document.querySelector("#modify-student-term-fees");
  const modifyStudentNumberOfTermsInput = document.querySelector("#modify-student-number-of-terms");
  const modifyStudentAddressInput = document.querySelector("#modify-student-address");
  const modifyStudentStatus = document.querySelector("#modify-student-status");
  const modifyStudentSearchIdInput = document.querySelector("#modify-student-search-id");
  const modifyStudentSearchNameInput = document.querySelector("#modify-student-search-name");
  const modifyStudentSearchCourseInput = document.querySelector("#modify-student-search-course");
  const modifyStudentSearchMonthInput = document.querySelector("#modify-student-search-month");
  const modifyStudentSearchYearInput = document.querySelector("#modify-student-search-year");
  const modifyStudentSearchButton = document.querySelector("#modify-student-search-btn");
  const modifyStudentSearchResetButton = document.querySelector("#modify-student-search-reset-btn");
  const modifyStudentSearchResults = document.querySelector("#modify-student-search-results");
  const modifyStudentSearchStatus = document.querySelector("#modify-student-search-status");
  const studentDeleteForm = document.querySelector("#student-delete-form");
  const deleteStudentIdInput = document.querySelector("#delete-student-id");
  const deleteStudentStatus = document.querySelector("#delete-student-status");
  const deleteStudentSearchIdInput = document.querySelector("#delete-student-search-id");
  const deleteStudentSearchNameInput = document.querySelector("#delete-student-search-name");
  const deleteStudentSearchCourseInput = document.querySelector("#delete-student-search-course");
  const deleteStudentSearchMonthInput = document.querySelector("#delete-student-search-month");
  const deleteStudentSearchYearInput = document.querySelector("#delete-student-search-year");
  const deleteStudentSearchButton = document.querySelector("#delete-student-search-btn");
  const deleteStudentSearchResetButton = document.querySelector("#delete-student-search-reset-btn");
  const deleteStudentSearchResults = document.querySelector("#delete-student-search-results");
  const deleteStudentSearchStatus = document.querySelector("#delete-student-search-status");
  const studentAddFeesForm = document.querySelector("#student-add-fees-form");
  const studentAddFeesStudentIdInput = document.querySelector("#student-add-fees-student-id");
  const studentAddFeesTermInput = document.querySelector("#student-add-fees-term");
  const studentAddFeesAmountInput = document.querySelector("#student-add-fees-amount");
  const studentAddFeesDateInput = document.querySelector("#student-add-fees-date");
  const studentAddFeesReceiptInput = document.querySelector("#student-add-fees-receipt");
  const studentAddFeesStatus = document.querySelector("#student-add-fees-status");
  const studentAddFeesSearchIdInput = document.querySelector("#student-add-fees-search-id");
  const studentAddFeesSearchNameInput = document.querySelector("#student-add-fees-search-name");
  const studentAddFeesSearchCourseInput = document.querySelector("#student-add-fees-search-course");
  const studentAddFeesSearchMonthInput = document.querySelector("#student-add-fees-search-month");
  const studentAddFeesSearchYearInput = document.querySelector("#student-add-fees-search-year");
  const studentAddFeesSearchButton = document.querySelector("#student-add-fees-search-btn");
  const studentAddFeesSearchResetButton = document.querySelector("#student-add-fees-search-reset-btn");
  const studentAddFeesSearchResults = document.querySelector("#student-add-fees-search-results");
  const studentAddFeesSearchStatus = document.querySelector("#student-add-fees-search-status");
  const studentModifyFeesForm = document.querySelector("#student-modify-fees-form");
  const studentModifyFeesStudentIdInput = document.querySelector("#student-modify-fees-student-id");
  const studentModifyFeesReceiptInput = document.querySelector("#student-modify-fees-receipt");
  const studentModifyFeesLoadButton = document.querySelector("#student-modify-fees-load");
  const studentModifyFeesTermInput = document.querySelector("#student-modify-fees-term");
  const studentModifyFeesAmountInput = document.querySelector("#student-modify-fees-amount");
  const studentModifyFeesDateInput = document.querySelector("#student-modify-fees-date");
  const studentModifyFeesStatus = document.querySelector("#student-modify-fees-status");
  const studentModifyFeesSearchIdInput = document.querySelector("#student-modify-fees-search-id");
  const studentModifyFeesSearchNameInput = document.querySelector("#student-modify-fees-search-name");
  const studentModifyFeesSearchCourseInput = document.querySelector("#student-modify-fees-search-course");
  const studentModifyFeesSearchMonthInput = document.querySelector("#student-modify-fees-search-month");
  const studentModifyFeesSearchYearInput = document.querySelector("#student-modify-fees-search-year");
  const studentModifyFeesSearchButton = document.querySelector("#student-modify-fees-search-btn");
  const studentModifyFeesSearchResetButton = document.querySelector("#student-modify-fees-search-reset-btn");
  const studentModifyFeesSearchResults = document.querySelector("#student-modify-fees-search-results");
  const studentModifyFeesSearchStatus = document.querySelector("#student-modify-fees-search-status");
  const ocrImageInput = document.querySelector("#student-ocr-image");
  const cameraButton = document.querySelector("#camera-btn");
  const cameraPanel = document.querySelector("#camera-panel");
  const cameraVideo = document.querySelector("#camera-video");
  const captureButton = document.querySelector("#capture-btn");
  const closeCameraButton = document.querySelector("#close-camera-btn");
  const extractButton = document.querySelector("#extract-btn");
  const ocrStatus = document.querySelector("#ocr-status");
  const ocrTextPreview = document.querySelector("#ocr-text-preview");
  let cameraStream = null;
  let capturedImageBlob = null;

  const setSavingState = (isSaving) => {
    if (!saveButton) {
      return;
    }

    saveButton.disabled = isSaving;
    saveButton.textContent = isSaving ? "Saving..." : "Save Student";
  };

  const setExtractingState = (isExtracting) => {
    if (!extractButton) {
      return;
    }

    extractButton.disabled = isExtracting;
    extractButton.textContent = isExtracting ? "Extracting..." : "Extract Text";
  };

  const setOcrStatus = (message, state = "") => {
    if (!ocrStatus) {
      return;
    }

    ocrStatus.textContent = message;
    ocrStatus.classList.remove("success", "error");
    if (state) {
      ocrStatus.classList.add(state);
    }
  };

  const setStudentQuickStatus = (message, state = "") => {
    if (!studentQuickStatus) {
      return;
    }

    studentQuickStatus.textContent = message;
    studentQuickStatus.classList.remove("info", "success", "error");
    if (state) {
      studentQuickStatus.classList.add(state);
    }
  };

  const setActiveStudentQuickButton = (activeButton) => {
    studentQuickButtons.forEach((button) => {
      button.classList.toggle("active", button === activeButton);
    });
  };

  const setFormStatus = (target, message, state = "") => {
    if (!target) {
      return;
    }

    target.textContent = message;
    target.classList.remove("success", "error");
    if (state) {
      target.classList.add(state);
    }
  };

  const normalizeKey = (value) => String(value || "").trim().toUpperCase();
  const normalizeTimingValue = (value) =>
    String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  const TIMING_SLOT_START_MINUTES = 8 * 60;
  const TIMING_SLOT_END_LIMIT_MINUTES = (21 * 60) + 30;
  const TIMING_SLOT_DURATION_MINUTES = 90;
  const TIMING_SLOT_STEP_MINUTES = 30;
  const TIMING_SLOT_OPTIONS = (() => {
    const options = [];
    for (
      let startMinutes = TIMING_SLOT_START_MINUTES;
      startMinutes + TIMING_SLOT_DURATION_MINUTES <= TIMING_SLOT_END_LIMIT_MINUTES;
      startMinutes += TIMING_SLOT_STEP_MINUTES
    ) {
      const endMinutes = startMinutes + TIMING_SLOT_DURATION_MINUTES;
      const formatMinutesToLabel = (minutes) => {
        const hours24 = Math.floor(minutes / 60);
        const minutesPart = minutes % 60;
        const meridiem = hours24 >= 12 ? "PM" : "AM";
        const hours12 = ((hours24 + 11) % 12) + 1;
        return `${hours12}:${String(minutesPart).padStart(2, "0")} ${meridiem}`;
      };
      options.push(`${formatMinutesToLabel(startMinutes)} - ${formatMinutesToLabel(endMinutes)}`);
    }
    return options;
  })();
  const setTimingSelectValue = (selectElement, timingValue) => {
    if (!(selectElement instanceof HTMLSelectElement)) {
      return;
    }

    const desiredValue = String(timingValue || "").trim();
    if (!desiredValue) {
      selectElement.value = "";
      return;
    }

    const normalizedDesired = normalizeTimingValue(desiredValue);
    const matchedOption = Array.from(selectElement.options).find(
      (option) => normalizeTimingValue(option.value) === normalizedDesired,
    );

    if (matchedOption) {
      selectElement.value = matchedOption.value;
      return;
    }

    const customOption = new Option(desiredValue, desiredValue);
    selectElement.add(customOption);
    selectElement.value = desiredValue;
  };
  const populateTimingSelectOptions = (selectElement) => {
    if (!(selectElement instanceof HTMLSelectElement)) {
      return;
    }

    const currentValue = String(selectElement.value || "").trim();
    selectElement.innerHTML = '<option value="">Select timings</option>';
    TIMING_SLOT_OPTIONS.forEach((timingOption) => {
      selectElement.add(new Option(timingOption, timingOption));
    });
    if (currentValue) {
      setTimingSelectValue(selectElement, currentValue);
    }
  };
  populateTimingSelectOptions(studentTimingsInput);
  populateTimingSelectOptions(modifyStudentTimingsInput);

  const QUALIFICATION_OPTIONS = ["SSC", "INTER", "DEGREE", "BTECH", "POST GRADUATION", "OTHER"];
  const OTHER_QUALIFICATION_OPTION = "OTHER";
  const normalizeQualificationOption = (value) =>
    String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase();
  const isKnownQualificationOption = (value) =>
    QUALIFICATION_OPTIONS.includes(normalizeQualificationOption(value));
  const updateQualificationOtherVisibility = (qualificationSelect, otherWrap, otherInput, keepOtherValue = false) => {
    const normalizedValue = normalizeQualificationOption(qualificationSelect?.value || "");
    const isOtherSelected = normalizedValue === OTHER_QUALIFICATION_OPTION;

    otherWrap?.classList.toggle("hidden", !isOtherSelected);
    if (otherInput) {
      otherInput.required = false;
      if (!isOtherSelected && !keepOtherValue) {
        otherInput.value = "";
      }
    }
  };
  const setQualificationFieldValue = (qualificationSelect, otherWrap, otherInput, rawQualification) => {
    if (!(qualificationSelect instanceof HTMLSelectElement)) {
      return;
    }

    const qualificationText = String(rawQualification || "").trim();
    const normalizedValue = normalizeQualificationOption(qualificationText);

    if (!qualificationText) {
      qualificationSelect.value = "";
      if (otherInput) {
        otherInput.value = "";
      }
      updateQualificationOtherVisibility(qualificationSelect, otherWrap, otherInput);
      return;
    }

    if (isKnownQualificationOption(normalizedValue) && normalizedValue !== OTHER_QUALIFICATION_OPTION) {
      qualificationSelect.value = normalizedValue;
      if (otherInput) {
        otherInput.value = "";
      }
      updateQualificationOtherVisibility(qualificationSelect, otherWrap, otherInput);
      return;
    }

    qualificationSelect.value = OTHER_QUALIFICATION_OPTION;
    if (otherInput) {
      otherInput.value = normalizedValue === OTHER_QUALIFICATION_OPTION ? "" : qualificationText;
    }
    updateQualificationOtherVisibility(qualificationSelect, otherWrap, otherInput, true);
  };
  const getQualificationFieldValue = (qualificationSelect, otherInput) => {
    if (!(qualificationSelect instanceof HTMLSelectElement)) {
      return "";
    }

    const normalizedValue = normalizeQualificationOption(qualificationSelect.value);
    if (normalizedValue === OTHER_QUALIFICATION_OPTION) {
      return String(otherInput?.value || "").trim();
    }
    return String(qualificationSelect.value || "").trim();
  };

  studentQualificationInput?.addEventListener("change", () => {
    updateQualificationOtherVisibility(
      studentQualificationInput,
      studentQualificationOtherWrap,
      studentQualificationOtherInput,
    );
  });
  modifyStudentQualificationInput?.addEventListener("change", () => {
    updateQualificationOtherVisibility(
      modifyStudentQualificationInput,
      modifyStudentQualificationOtherWrap,
      modifyStudentQualificationOtherInput,
    );
  });
  updateQualificationOtherVisibility(
    studentQualificationInput,
    studentQualificationOtherWrap,
    studentQualificationOtherInput,
  );
  updateQualificationOtherVisibility(
    modifyStudentQualificationInput,
    modifyStudentQualificationOtherWrap,
    modifyStudentQualificationOtherInput,
  );

  const REQUIRED_FEE_TERMS = [1, 2, 3, 4];
  const toTermSelectionValue = (value) => {
    const parsed = Number(value);
    return REQUIRED_FEE_TERMS.includes(parsed) ? String(parsed) : "";
  };

  const parseTermFilter = (value) => {
    const parsed = Number(String(value || "").trim());
    if (!REQUIRED_FEE_TERMS.includes(parsed)) {
      return null;
    }
    return parsed;
  };
  const toNumberOfTermsSelectionValue = (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return "";
    }
    const rounded = Math.round(parsed);
    if (rounded < 1 || rounded > 4) {
      return "";
    }
    return String(rounded);
  };

  const toDateInputValue = (value) => {
    if (!value) {
      return "";
    }
    return String(value).split(" ")[0];
  };

  const fetchStudentById = async (studentId) => {
    const normalizedStudentId = normalizeKey(studentId);
    if (!normalizedStudentId) {
      throw new Error("Student ID is required.");
    }

    const response = await fetch(`/api/students?student_id=${encodeURIComponent(normalizedStudentId)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to fetch student.");
    }

    const students = Array.isArray(data.students) ? data.students : [];
    const student = students.find(
      (item) => normalizeKey(item.student_id) === normalizedStudentId,
    );
    if (!student) {
      throw new Error("Student not found.");
    }

    return student;
  };

  const formatJoinDateForSearch = (value) => {
    const rawDate = toDateInputValue(value);
    if (!rawDate) {
      return "-";
    }

    const parsed = new Date(`${rawDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return rawDate;
    }

    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = String(parsed.getFullYear());
    return `${day}-${month}-${year}`;
  };

  const fetchStudentsByFilters = async (filters = {}) => {
    const params = new URLSearchParams();
    const studentId = String(filters.student_id || "").trim();
    const studentName = String(filters.name || "").trim();
    const studentCourse = String(filters.course || "").trim();
    const joinMonth = String(filters.join_month || "").trim();
    const joinYear = String(filters.join_year || "").trim();

    if (studentId) {
      params.set("student_id", studentId);
    }
    if (studentName) {
      params.set("name", studentName);
    }
    if (studentCourse) {
      params.set("course", studentCourse);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    const query = params.toString();
    const response = await fetch(`/api/students${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to search students.");
    }

    return Array.isArray(data.students) ? data.students : [];
  };

  const autoFillRecommendedFeeAmount = async () => {
    const studentId = normalizeKey(feesStudentIdInput?.value);
    const term = Number(feeTermSelect?.value || 0);
    if (!studentId || ![1, 2, 3, 4].includes(term)) {
      return;
    }

    try {
      const response = await fetch(
        `/api/fees/recommended-amount?student_id=${encodeURIComponent(studentId)}&term=${encodeURIComponent(term)}`,
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return;
      }
      const recommendedAmount = Number(data.recommended_amount);
      if (feeAmountInput && Number.isFinite(recommendedAmount) && recommendedAmount >= 0) {
        feeAmountInput.value = String(Math.round(recommendedAmount));
      }
    } catch (error) {
      console.error(error);
    }
  };

  const bindStudentSearch = (config) => {
    const {
      studentIdFilterInput,
      studentNameFilterInput,
      studentCourseFilterInput,
      studentMonthFilterInput,
      studentYearFilterInput,
      searchButton,
      resetButton,
      resultsSelect,
      statusTarget,
      targetStudentIdInput,
      onStudentSelected,
      defaultStatus = "Search by ID, name, course, month, or year.",
    } = config || {};

    if (!searchButton || !resultsSelect || !targetStudentIdInput) {
      return;
    }

    let matchedStudents = [];

    const setSearchStatus = (message, state = "") => {
      setFormStatus(statusTarget, message, state);
    };

    const setSearchState = (isLoading) => {
      searchButton.disabled = isLoading;
      searchButton.textContent = isLoading ? "Searching..." : "Search";
    };

    const resetResults = () => {
      matchedStudents = [];
      resultsSelect.innerHTML = '<option value="">Select student</option>';
    };

    const applySelectedStudent = async () => {
      const selectedId = normalizeKey(resultsSelect.value);
      if (!selectedId) {
        return;
      }

      const selectedStudent = matchedStudents.find(
        (item) => normalizeKey(item.student_id) === selectedId,
      );
      if (!selectedStudent) {
        setSearchStatus("Selected student was not found in current search results.", "error");
        return;
      }

      targetStudentIdInput.value = normalizeKey(selectedStudent.student_id);

      if (typeof onStudentSelected === "function") {
        await onStudentSelected(selectedStudent);
      }

      setSearchStatus(`Selected ${normalizeKey(selectedStudent.student_id)}.`, "success");
    };

    searchButton.addEventListener("click", async () => {
      setSearchState(true);
      setSearchStatus("Searching students...");

      try {
        matchedStudents = await fetchStudentsByFilters({
          student_id: studentIdFilterInput?.value || "",
          name: studentNameFilterInput?.value || "",
          course: studentCourseFilterInput?.value || "",
          join_month: studentMonthFilterInput?.value || "",
          join_year: studentYearFilterInput?.value || "",
        });

        resultsSelect.innerHTML = '<option value="">Select student</option>';
        matchedStudents.forEach((student) => {
          const normalizedStudentId = normalizeKey(student.student_id);
          const fullName = String(student.full_name || "").trim();
          const course = String(student.course || "").trim();
          const joiningDate = formatJoinDateForSearch(student.joining_date || student.created_at);
          const labelParts = [`${normalizedStudentId} - ${fullName}`];
          if (course) {
            labelParts.push(`(${course})`);
          }
          labelParts.push(`Joined ${joiningDate}`);
          const option = new Option(labelParts.join(" "), normalizedStudentId);
          resultsSelect.add(option);
        });

        if (!matchedStudents.length) {
          setSearchStatus("No students found for current filters.", "error");
          return;
        }

        if (matchedStudents.length === 1) {
          resultsSelect.value = normalizeKey(matchedStudents[0].student_id);
          await applySelectedStudent();
          return;
        }

        setSearchStatus(`Found ${matchedStudents.length} students. Select one from results.`, "success");
      } catch (error) {
        resetResults();
        setSearchStatus(error.message || "Failed to search students.", "error");
      } finally {
        setSearchState(false);
      }
    });

    resetButton?.addEventListener("click", () => {
      if (studentIdFilterInput) {
        studentIdFilterInput.value = "";
      }
      if (studentNameFilterInput) {
        studentNameFilterInput.value = "";
      }
      if (studentCourseFilterInput) {
        studentCourseFilterInput.value = "";
      }
      if (studentMonthFilterInput) {
        studentMonthFilterInput.value = "";
      }
      if (studentYearFilterInput) {
        studentYearFilterInput.value = "";
      }
      resetResults();
      setSearchStatus(defaultStatus);
    });

    resultsSelect.addEventListener("change", async () => {
      try {
        await applySelectedStudent();
      } catch (error) {
        setSearchStatus(error.message || "Failed to select student.", "error");
      }
    });

    resetResults();
  };

  const fillFormFromExtractedFields = (fields) => {
    const safeFields = fields && typeof fields === "object" ? fields : {};

    if (studentNameInput) {
      studentNameInput.value = safeFields.full_name || "";
    }
    if (studentEmailInput) {
      studentEmailInput.value = safeFields.email || "";
    }
    if (studentPhoneInput) {
      studentPhoneInput.value = safeFields.phone || "";
    }
    if (studentCourseInput) {
      setCourseSelectValue(studentCourseInput, safeFields.course || "");
    }
    if (studentDurationInput) {
      studentDurationInput.value = safeFields.duration || "";
    }
    if (studentTimingsInput) {
      setTimingSelectValue(studentTimingsInput, safeFields.timings || "");
    }
    setQualificationFieldValue(
      studentQualificationInput,
      studentQualificationOtherWrap,
      studentQualificationOtherInput,
      safeFields.qualification || "",
    );
    if (studentModeInput) {
      studentModeInput.value = safeFields.mode || "";
    }
    if (studentTotalFeesInput) {
      studentTotalFeesInput.value = safeFields.total_fees || "";
    }
    if (studentFeesPaidInput) {
      studentFeesPaidInput.value = safeFields.fees_paid || "";
    }
    if (studentTermFeesInput) {
      studentTermFeesInput.value = toTermSelectionValue(safeFields.term_fees);
    }
    if (studentNumberOfTermsInput) {
      studentNumberOfTermsInput.value = toNumberOfTermsSelectionValue(safeFields.number_of_terms) || "4";
    }
    if (studentAddressInput) {
      studentAddressInput.value = safeFields.address || "";
    }

    const plan = findCoursePlanByName(safeFields.course || "");
    if (plan) {
      if (studentTotalFeesInput) {
        studentTotalFeesInput.value = String(parseAmount(plan.total_fees));
      }
      if (studentDurationInput) {
        studentDurationInput.value = String(plan.duration || "");
      }
    }
  };

  const applyCoursePlanToCourseFields = (courseName, totalFeesInput, durationInput) => {
    const plan = findCoursePlanByName(courseName);
    if (!plan) {
      if (durationInput) {
        durationInput.value = "";
      }
      return;
    }
    if (totalFeesInput) {
      totalFeesInput.value = String(parseAmount(plan.total_fees));
    }
    if (durationInput) {
      durationInput.value = String(plan.duration || "");
    }
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }

    if (cameraVideo) {
      cameraVideo.srcObject = null;
    }

    cameraPanel?.classList.add("hidden");
  };

  const openCameraFilePicker = () => {
    if (!ocrImageInput) {
      return false;
    }

    ocrImageInput.setAttribute("accept", "image/*");
    ocrImageInput.setAttribute("capture", "environment");
    ocrImageInput.click();
    return true;
  };

  const loadNextStudentId = async () => {
    if (!studentIdInput) {
      return;
    }

    try {
      const response = await fetch("/api/students/next-id");
      if (!response.ok) {
        throw new Error("Unable to generate student ID.");
      }

      const data = await response.json();
      studentIdInput.value = data.student_id || "";
    } catch (error) {
      console.error(error);
      studentIdInput.value = "";
    }
  };

  const showStudentActionPanel = async (panelKey, activeButton, statusText) => {
    const normalizedPanelKey = String(panelKey || "").trim();
    studentActionPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.studentPanel === normalizedPanelKey);
    });

    setActiveStudentQuickButton(activeButton);
    setStudentQuickStatus(statusText, "info");

    if (normalizedPanelKey === "add-student") {
      studentNameInput?.focus();
      return;
    }

    if (normalizedPanelKey === "add-fees") {
      if (studentAddFeesDateInput && !studentAddFeesDateInput.value) {
        studentAddFeesDateInput.value = getTodayDateValue();
      }
      if (studentAddFeesReceiptInput && !studentAddFeesReceiptInput.value) {
        try {
          studentAddFeesReceiptInput.value = await fetchNextReceiptNumberValue();
        } catch (error) {
          setFormStatus(studentAddFeesStatus, error.message || "Unable to generate receipt number.", "error");
        }
      }
      if (studentAddFeesStudentIdInput && !studentAddFeesStudentIdInput.value) {
        const preferredStudentId = normalizeKey(lastSavedStudentId || studentIdInput?.value || "");
        if (preferredStudentId) {
          studentAddFeesStudentIdInput.value = preferredStudentId;
        }
      }
      return;
    }

    if (normalizedPanelKey === "modify-student") {
      modifyStudentIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "delete-student") {
      deleteStudentIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "show-students") {
      const showStudentIdFilter = document.querySelector("#filter-student-id");
      showStudentIdFilter?.focus();
      document.dispatchEvent(new CustomEvent("show-student-view-opened"));
      return;
    }

    if (normalizedPanelKey === "full-details") {
      const fullDetailsQueryFilter = document.querySelector("#student-full-filter-query");
      fullDetailsQueryFilter?.focus();
      document.dispatchEvent(new CustomEvent("student-full-details-opened"));
      return;
    }

    if (normalizedPanelKey === "modify-fees") {
      studentModifyFeesStudentIdInput?.focus();
    }
  };

  loadNextStudentId();
  if (studentNumberOfTermsInput && !studentNumberOfTermsInput.value) {
    studentNumberOfTermsInput.value = "4";
  }
  setStudentQuickStatus("Click an action button to open details.");

  studentCourseInput?.addEventListener("change", () => {
    applyCoursePlanToCourseFields(studentCourseInput.value, studentTotalFeesInput, studentDurationInput);
  });

  modifyStudentCourseInput?.addEventListener("change", () => {
    applyCoursePlanToCourseFields(modifyStudentCourseInput.value, modifyStudentTotalFeesInput, modifyStudentDurationInput);
  });

  document.addEventListener("course-plans-updated", () => {
    if (studentCourseInput?.value) {
      applyCoursePlanToCourseFields(studentCourseInput.value, studentTotalFeesInput, studentDurationInput);
    }
    if (modifyStudentCourseInput?.value) {
      applyCoursePlanToCourseFields(modifyStudentCourseInput.value, modifyStudentTotalFeesInput, modifyStudentDurationInput);
    }
  });

  studentActionAddButton?.addEventListener("click", async () => {
    await showStudentActionPanel("add-student", studentActionAddButton, "Add student details form is open.");
  });

  studentActionModifyButton?.addEventListener("click", async () => {
    await showStudentActionPanel("modify-student", studentActionModifyButton, "Modify student details form is open.");
  });

  studentActionDeleteButton?.addEventListener("click", async () => {
    await showStudentActionPanel("delete-student", studentActionDeleteButton, "Delete student details form is open.");
  });

  studentActionShowButton?.addEventListener("click", async () => {
    await showStudentActionPanel("show-students", studentActionShowButton, "Students list and search are open.");
  });

  studentActionFullDetailsButton?.addEventListener("click", async () => {
    await showStudentActionPanel(
      "full-details",
      studentActionFullDetailsButton,
      "Full student details cards and search are open.",
    );
  });

  let loadedModifyStudentId = "";
  let loadedModifyFeeReceipt = "";

  const loadModifyStudentDetails = async () => {
    const studentId = normalizeKey(modifyStudentIdInput?.value);
    if (!studentId) {
      setFormStatus(modifyStudentStatus, "Please enter Student ID.", "error");
      return;
    }

    setFormStatus(modifyStudentStatus, "Loading student details...");
    try {
      const student = await fetchStudentById(studentId);
      loadedModifyStudentId = normalizeKey(student.student_id);
      if (modifyStudentIdInput) {
        modifyStudentIdInput.value = loadedModifyStudentId;
      }
      if (modifyStudentNameInput) {
        modifyStudentNameInput.value = student.full_name || "";
      }
      if (modifyStudentEmailInput) {
        modifyStudentEmailInput.value = student.email || "";
      }
      if (modifyStudentPhoneInput) {
        modifyStudentPhoneInput.value = student.phone || "";
      }
      if (modifyStudentCourseInput) {
        setCourseSelectValue(modifyStudentCourseInput, student.course || "");
      }
      if (modifyStudentDurationInput) {
        const durationFromPlan = findCoursePlanByName(student.course || "")?.duration || "";
        modifyStudentDurationInput.value = student.course_duration || durationFromPlan || "";
      }
      if (modifyStudentTimingsInput) {
        setTimingSelectValue(modifyStudentTimingsInput, student.timings || "");
      }
      setQualificationFieldValue(
        modifyStudentQualificationInput,
        modifyStudentQualificationOtherWrap,
        modifyStudentQualificationOtherInput,
        student.qualification || "",
      );
      if (modifyStudentModeInput) {
        modifyStudentModeInput.value = student.mode || "";
      }
      if (modifyStudentTotalFeesInput) {
        const totalFees = Number(student.effective_total_fees ?? student.course_total_fees ?? student.total_fees);
        modifyStudentTotalFeesInput.value = Number.isFinite(totalFees) ? String(Math.round(totalFees)) : "";
      }
      if (modifyStudentFeesPaidInput) {
        const feesPaid = Number(student.fees_paid);
        modifyStudentFeesPaidInput.value = Number.isFinite(feesPaid) ? String(Math.round(feesPaid)) : "";
      }
      if (modifyStudentTermFeesInput) {
        modifyStudentTermFeesInput.value = toTermSelectionValue(student.term_fees);
      }
      if (modifyStudentNumberOfTermsInput) {
        modifyStudentNumberOfTermsInput.value = toNumberOfTermsSelectionValue(student.number_of_terms) || "4";
      }
      if (modifyStudentAddressInput) {
        modifyStudentAddressInput.value = student.address || "";
      }
      setFormStatus(modifyStudentStatus, `Loaded ${loadedModifyStudentId}. You can update now.`, "success");
    } catch (error) {
      loadedModifyStudentId = "";
      setFormStatus(modifyStudentStatus, error.message || "Failed to load student.", "error");
    }
  };

  bindStudentSearch({
    studentIdFilterInput: modifyStudentSearchIdInput,
    studentNameFilterInput: modifyStudentSearchNameInput,
    studentCourseFilterInput: modifyStudentSearchCourseInput,
    studentMonthFilterInput: modifyStudentSearchMonthInput,
    studentYearFilterInput: modifyStudentSearchYearInput,
    searchButton: modifyStudentSearchButton,
    resetButton: modifyStudentSearchResetButton,
    resultsSelect: modifyStudentSearchResults,
    statusTarget: modifyStudentSearchStatus,
    targetStudentIdInput: modifyStudentIdInput,
    onStudentSelected: async () => {
      await loadModifyStudentDetails();
    },
  });

  bindStudentSearch({
    studentIdFilterInput: deleteStudentSearchIdInput,
    studentNameFilterInput: deleteStudentSearchNameInput,
    studentCourseFilterInput: deleteStudentSearchCourseInput,
    studentMonthFilterInput: deleteStudentSearchMonthInput,
    studentYearFilterInput: deleteStudentSearchYearInput,
    searchButton: deleteStudentSearchButton,
    resetButton: deleteStudentSearchResetButton,
    resultsSelect: deleteStudentSearchResults,
    statusTarget: deleteStudentSearchStatus,
    targetStudentIdInput: deleteStudentIdInput,
  });

  bindStudentSearch({
    studentIdFilterInput: studentAddFeesSearchIdInput,
    studentNameFilterInput: studentAddFeesSearchNameInput,
    studentCourseFilterInput: studentAddFeesSearchCourseInput,
    studentMonthFilterInput: studentAddFeesSearchMonthInput,
    studentYearFilterInput: studentAddFeesSearchYearInput,
    searchButton: studentAddFeesSearchButton,
    resetButton: studentAddFeesSearchResetButton,
    resultsSelect: studentAddFeesSearchResults,
    statusTarget: studentAddFeesSearchStatus,
    targetStudentIdInput: studentAddFeesStudentIdInput,
  });

  bindStudentSearch({
    studentIdFilterInput: studentModifyFeesSearchIdInput,
    studentNameFilterInput: studentModifyFeesSearchNameInput,
    studentCourseFilterInput: studentModifyFeesSearchCourseInput,
    studentMonthFilterInput: studentModifyFeesSearchMonthInput,
    studentYearFilterInput: studentModifyFeesSearchYearInput,
    searchButton: studentModifyFeesSearchButton,
    resetButton: studentModifyFeesSearchResetButton,
    resultsSelect: studentModifyFeesSearchResults,
    statusTarget: studentModifyFeesSearchStatus,
    targetStudentIdInput: studentModifyFeesStudentIdInput,
  });

  modifyStudentLoadButton?.addEventListener("click", async () => {
    await loadModifyStudentDetails();
  });

  studentModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const studentId = normalizeKey(modifyStudentIdInput?.value);
    if (!studentId) {
      setFormStatus(modifyStudentStatus, "Student ID is required.", "error");
      return;
    }
    if (!loadedModifyStudentId || loadedModifyStudentId !== studentId) {
      setFormStatus(modifyStudentStatus, "Load student details first, then update.", "error");
      return;
    }

    const totalFeesRaw = modifyStudentTotalFeesInput?.value || "";
    const feesPaidRaw = modifyStudentFeesPaidInput?.value || "";
    const termFeesRaw = modifyStudentTermFeesInput?.value || "";
    const numberOfTermsRaw = modifyStudentNumberOfTermsInput?.value || "";
    const parsedTermFees = Number(termFeesRaw);
    const parsedNumberOfTerms = Number(numberOfTermsRaw);
    const payload = {
      full_name: modifyStudentNameInput?.value || "",
      email: modifyStudentEmailInput?.value || "",
      phone: modifyStudentPhoneInput?.value || "",
      course: modifyStudentCourseInput?.value || "",
      timings: modifyStudentTimingsInput?.value || "",
      qualification: getQualificationFieldValue(
        modifyStudentQualificationInput,
        modifyStudentQualificationOtherInput,
      ),
      mode: modifyStudentModeInput?.value || "",
      total_fees: totalFeesRaw === "" ? 0 : Number(totalFeesRaw),
      fees_paid: feesPaidRaw === "" ? 0 : Number(feesPaidRaw),
      term_fees: REQUIRED_FEE_TERMS.includes(parsedTermFees) ? parsedTermFees : 1,
      number_of_terms: [1, 2, 3, 4].includes(parsedNumberOfTerms) ? parsedNumberOfTerms : 4,
      address: modifyStudentAddressInput?.value || "",
    };
    if (
      !Number.isFinite(payload.total_fees) ||
      !Number.isFinite(payload.fees_paid) ||
      payload.total_fees < 0 ||
      payload.fees_paid < 0
    ) {
      setFormStatus(modifyStudentStatus, "Total fees and fees paid must be valid non-negative numbers.", "error");
      return;
    }
    if (payload.fees_paid > payload.total_fees) {
      setFormStatus(modifyStudentStatus, "Fees paid cannot be greater than total fees.", "error");
      return;
    }

    const saveModifyStudentButton = document.querySelector("#modify-student-save");
    if (saveModifyStudentButton) {
      saveModifyStudentButton.disabled = true;
      saveModifyStudentButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update student.");
      }

      setFormStatus(modifyStudentStatus, `Student ${studentId} updated successfully.`, "success");
    } catch (error) {
      setFormStatus(modifyStudentStatus, error.message || "Failed to update student.", "error");
    } finally {
      if (saveModifyStudentButton) {
        saveModifyStudentButton.disabled = false;
        saveModifyStudentButton.textContent = "Update Student";
      }
    }
  });

  studentDeleteForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const studentId = normalizeKey(deleteStudentIdInput?.value);
    if (!studentId) {
      setFormStatus(deleteStudentStatus, "Student ID is required.", "error");
      return;
    }

    const shouldDelete = window.confirm(
      `Delete ${studentId}? This will also delete all fee records for this student.`,
    );
    if (!shouldDelete) {
      return;
    }

    const deleteStudentButton = document.querySelector("#delete-student-confirm");
    if (deleteStudentButton) {
      deleteStudentButton.disabled = true;
      deleteStudentButton.textContent = "Deleting...";
    }

    try {
      const response = await fetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to delete student.");
      }

      setFormStatus(deleteStudentStatus, `Student ${studentId} deleted successfully.`, "success");
      studentDeleteForm.reset();
    } catch (error) {
      setFormStatus(deleteStudentStatus, error.message || "Failed to delete student.", "error");
    } finally {
      if (deleteStudentButton) {
        deleteStudentButton.disabled = false;
        deleteStudentButton.textContent = "Delete Student";
      }
    }
  });

  studentAddFeesForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      receipt_number: studentAddFeesReceiptInput?.value || null,
      student_id: studentAddFeesStudentIdInput?.value || "",
      term: Number(studentAddFeesTermInput?.value || 0),
      amount: Number(studentAddFeesAmountInput?.value || 0),
      payment_date: studentAddFeesDateInput?.value || "",
    };

    const addFeesSaveButton = document.querySelector("#student-add-fees-save");
    if (addFeesSaveButton) {
      addFeesSaveButton.disabled = true;
      addFeesSaveButton.textContent = "Saving...";
    }

    try {
      if (!payload.receipt_number && studentAddFeesReceiptInput) {
        studentAddFeesReceiptInput.value = await fetchNextReceiptNumberValue();
        payload.receipt_number = studentAddFeesReceiptInput.value;
      }

      const response = await fetch("/api/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save fee.");
      }

      setFormStatus(
        studentAddFeesStatus,
        `Fee saved. Receipt ${data.receipt_number} for ${data.student_id} (Term ${data.term}).`,
        "success",
      );
      const currentStudentId = normalizeKey(studentAddFeesStudentIdInput?.value);
      studentAddFeesForm.reset();
      if (studentAddFeesStudentIdInput && currentStudentId) {
        studentAddFeesStudentIdInput.value = currentStudentId;
      }
      if (studentAddFeesDateInput) {
        studentAddFeesDateInput.value = getTodayDateValue();
      }
      if (studentAddFeesReceiptInput) {
        studentAddFeesReceiptInput.value = await fetchNextReceiptNumberValue();
      }
    } catch (error) {
      setFormStatus(studentAddFeesStatus, error.message || "Failed to save fee.", "error");
    } finally {
      if (addFeesSaveButton) {
        addFeesSaveButton.disabled = false;
        addFeesSaveButton.textContent = "Save Fee";
      }
    }
  });

  studentModifyFeesLoadButton?.addEventListener("click", async () => {
    const studentId = normalizeKey(studentModifyFeesStudentIdInput?.value);
    const receiptNumber = normalizeKey(studentModifyFeesReceiptInput?.value);
    if (!studentId || !receiptNumber) {
      setFormStatus(studentModifyFeesStatus, "Student ID and Receipt Number are required.", "error");
      return;
    }

    setFormStatus(studentModifyFeesStatus, "Loading fee details...");
    try {
      const student = await fetchStudentById(studentId);
      const fees = Array.isArray(student.fees) ? student.fees : [];
      const fee = fees.find((item) => normalizeKey(item.receipt_number) === receiptNumber);
      if (!fee) {
        throw new Error("Fee record not found for this student and receipt number.");
      }

      loadedModifyFeeReceipt = receiptNumber;
      if (studentModifyFeesTermInput) {
        studentModifyFeesTermInput.value = String(fee.term || "");
      }
      if (studentModifyFeesAmountInput) {
        studentModifyFeesAmountInput.value = String(Math.round(Number(fee.amount || 0)));
      }
      if (studentModifyFeesDateInput) {
        studentModifyFeesDateInput.value = toDateInputValue(fee.payment_date);
      }
      setFormStatus(studentModifyFeesStatus, `Loaded ${receiptNumber}. You can update now.`, "success");
    } catch (error) {
      loadedModifyFeeReceipt = "";
      setFormStatus(studentModifyFeesStatus, error.message || "Failed to load fee.", "error");
    }
  });

  studentModifyFeesForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const receiptNumber = normalizeKey(studentModifyFeesReceiptInput?.value);
    if (!receiptNumber) {
      setFormStatus(studentModifyFeesStatus, "Receipt Number is required.", "error");
      return;
    }
    if (!loadedModifyFeeReceipt || loadedModifyFeeReceipt !== receiptNumber) {
      setFormStatus(studentModifyFeesStatus, "Load fee details first, then update.", "error");
      return;
    }

    const payload = {
      term: Number(studentModifyFeesTermInput?.value || 0),
      amount: Number(studentModifyFeesAmountInput?.value || 0),
      payment_date: studentModifyFeesDateInput?.value || "",
    };

    const modifyFeesSaveButton = document.querySelector("#student-modify-fees-save");
    if (modifyFeesSaveButton) {
      modifyFeesSaveButton.disabled = true;
      modifyFeesSaveButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/fees/${encodeURIComponent(receiptNumber)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update fee.");
      }

      setFormStatus(studentModifyFeesStatus, `Fee ${receiptNumber} updated successfully.`, "success");
    } catch (error) {
      setFormStatus(studentModifyFeesStatus, error.message || "Failed to update fee.", "error");
    } finally {
      if (modifyFeesSaveButton) {
        modifyFeesSaveButton.disabled = false;
        modifyFeesSaveButton.textContent = "Update Fee";
      }
    }
  });

  ocrImageInput?.addEventListener("change", () => {
    if (ocrImageInput.files?.length) {
      capturedImageBlob = null;
      setOcrStatus("Image selected from device.", "");
    }
  });

  cameraButton?.addEventListener("click", async () => {
    const hasLiveCameraSupport = Boolean(navigator.mediaDevices?.getUserMedia);

    if (!hasLiveCameraSupport || !window.isSecureContext) {
      const pickerOpened = openCameraFilePicker();
      if (!window.isSecureContext) {
        setOcrStatus(
          pickerOpened
            ? "Live camera preview needs HTTPS. Opened phone camera/file picker instead."
            : "Live camera preview needs HTTPS.",
          "error",
        );
      } else {
        setOcrStatus(
          pickerOpened
            ? "Live camera preview is not supported. Opened phone camera/file picker instead."
            : "Camera is not supported in this browser.",
          "error",
        );
      }
      return;
    }

    try {
      stopCamera();
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });

      if (cameraVideo) {
        cameraVideo.srcObject = cameraStream;
      }

      cameraPanel?.classList.remove("hidden");
      setOcrStatus("Camera started. Capture the image.", "");
    } catch (error) {
      const pickerOpened = openCameraFilePicker();
      setOcrStatus(
        pickerOpened
          ? "Unable to access live camera. Opened phone camera/file picker instead."
          : "Unable to access camera. Check camera permission.",
        "error",
      );
    }
  });

  closeCameraButton?.addEventListener("click", () => {
    stopCamera();
    setOcrStatus("Camera closed.", "");
  });

  captureButton?.addEventListener("click", async () => {
    if (!cameraVideo || !cameraVideo.videoWidth || !cameraVideo.videoHeight) {
      setOcrStatus("Camera frame is not ready yet.", "error");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = cameraVideo.videoWidth;
    canvas.height = cameraVideo.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setOcrStatus("Unable to capture image from camera.", "error");
      return;
    }

    context.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) {
      setOcrStatus("Failed to capture camera image.", "error");
      return;
    }

    capturedImageBlob = blob;
    if (ocrImageInput) {
      ocrImageInput.value = "";
    }

    stopCamera();
    setOcrStatus("Image captured from camera. Click Extract Text.", "success");
  });

  if (extractButton) {
    extractButton.addEventListener("click", async () => {
      const selectedImage = ocrImageInput?.files?.[0];
      const imageToExtract = selectedImage || capturedImageBlob;
      if (!imageToExtract) {
        setOcrStatus("Please choose an image or capture from camera first.", "error");
        return;
      }

      setExtractingState(true);
      setOcrStatus("Extracting text from image. First run can take longer...", "");

      try {
        const formData = new FormData();
        const fileName = selectedImage ? selectedImage.name : "camera-capture.jpg";
        formData.append("image", imageToExtract, fileName);

        const response = await fetch("/api/students/extract", {
          method: "POST",
          body: formData,
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || "Failed to extract text from image.");
        }

        if (ocrTextPreview) {
          ocrTextPreview.value = data.text || "";
        }

        fillFormFromExtractedFields(data.fields);
        setOcrStatus("Text extracted and form fields populated.", "success");
      } catch (error) {
        setOcrStatus(error.message || "Text extraction failed.", "error");
      } finally {
        setExtractingState(false);
      }
    });
  }

  studentForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    setSavingState(true);

    try {
      if (!studentIdInput?.value) {
        await loadNextStudentId();
      }

      const totalFeesRaw = studentTotalFeesInput?.value || "";
      const feesPaidRaw = studentFeesPaidInput?.value || "";
      const termFeesRaw = studentTermFeesInput?.value || "";
      const numberOfTermsRaw = studentNumberOfTermsInput?.value || "";
      const parsedTermFees = Number(termFeesRaw);
      const parsedNumberOfTerms = Number(numberOfTermsRaw);
      const payload = {
        student_id: studentIdInput?.value || null,
        full_name: studentNameInput?.value || "",
        email: studentEmailInput?.value || "",
        phone: studentPhoneInput?.value || "",
        course: studentCourseInput?.value || "",
        timings: studentTimingsInput?.value || "",
        qualification: getQualificationFieldValue(
          studentQualificationInput,
          studentQualificationOtherInput,
        ),
        mode: studentModeInput?.value || "",
        total_fees: totalFeesRaw === "" ? 0 : Number(totalFeesRaw),
        fees_paid: feesPaidRaw === "" ? 0 : Number(feesPaidRaw),
        term_fees: REQUIRED_FEE_TERMS.includes(parsedTermFees) ? parsedTermFees : 1,
        number_of_terms: [1, 2, 3, 4].includes(parsedNumberOfTerms) ? parsedNumberOfTerms : 4,
        address: studentAddressInput?.value || "",
      };
      if (
        !Number.isFinite(payload.total_fees) ||
        !Number.isFinite(payload.fees_paid) ||
        payload.total_fees < 0 ||
        payload.fees_paid < 0
      ) {
        throw new Error("Total fees and fees paid must be valid non-negative numbers.");
      }
      if (payload.fees_paid > payload.total_fees) {
        throw new Error("Fees paid cannot be greater than total fees.");
      }

      const response = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save student.");
      }

      lastSavedStudentId = (data.student_id || "").trim().toUpperCase();
      alert(`Student ${data.student_id} saved successfully.`);
      studentForm.reset();
      if (studentNumberOfTermsInput) {
        studentNumberOfTermsInput.value = "4";
      }
      populateTimingSelectOptions(studentTimingsInput);
      setQualificationFieldValue(
        studentQualificationInput,
        studentQualificationOtherWrap,
        studentQualificationOtherInput,
        "",
      );
      capturedImageBlob = null;
      stopCamera();
      if (ocrTextPreview) {
        ocrTextPreview.value = "";
      }
      setOcrStatus("Upload a student document image and click Extract Text.", "");
      await loadNextStudentId();
    } catch (error) {
      alert(error.message || "Failed to save student.");
    } finally {
      setSavingState(false);
    }
  });
}

if (feesForm) {
  const feesQuickButtons = document.querySelectorAll(".fees-quick-btn");
  const feesQuickStatus = document.querySelector("#fees-quick-status");
  const feesActionAddButton = document.querySelector("#fees-action-add");
  const feesActionModifyButton = document.querySelector("#fees-action-modify");
  const feesActionBalanceButton = document.querySelector("#fees-action-balance");
  const feesActionCompleteButton = document.querySelector("#fees-action-complete");
  const feesActionPendingButton = document.querySelector("#fees-action-pending");
  const feesActionPanels = document.querySelectorAll(".fees-action-panel");

  const feesAddSearchIdInput = document.querySelector("#fees-add-search-id");
  const feesAddSearchNameInput = document.querySelector("#fees-add-search-name");
  const feesAddSearchCourseInput = document.querySelector("#fees-add-search-course");
  const feesAddSearchMonthInput = document.querySelector("#fees-add-search-month");
  const feesAddSearchTermInput = document.querySelector("#fees-add-search-term");
  const feesAddSearchYearInput = document.querySelector("#fees-add-search-year");
  const feesAddSearchButton = document.querySelector("#fees-add-search-btn");
  const feesAddSearchResetButton = document.querySelector("#fees-add-search-reset-btn");
  const feesAddSearchResults = document.querySelector("#fees-add-search-results");
  const feesAddSearchStatus = document.querySelector("#fees-add-search-status");
  const feesModifySearchIdInput = document.querySelector("#fees-modify-search-id");
  const feesModifySearchNameInput = document.querySelector("#fees-modify-search-name");
  const feesModifySearchCourseInput = document.querySelector("#fees-modify-search-course");
  const feesModifySearchMonthInput = document.querySelector("#fees-modify-search-month");
  const feesModifySearchYearInput = document.querySelector("#fees-modify-search-year");
  const feesModifySearchButton = document.querySelector("#fees-modify-search-btn");
  const feesModifySearchResetButton = document.querySelector("#fees-modify-search-reset-btn");
  const feesModifySearchResults = document.querySelector("#fees-modify-search-results");
  const feesModifySearchStatus = document.querySelector("#fees-modify-search-status");

  const feesModifyForm = document.querySelector("#fees-modify-form");
  const feesModifyStudentIdInput = document.querySelector("#fees-modify-student-id");
  const feesModifyReceiptInput = document.querySelector("#fees-modify-receipt");
  const feesModifyLoadButton = document.querySelector("#fees-modify-load");
  const feesModifyTermInput = document.querySelector("#fees-modify-term");
  const feesModifyAmountInput = document.querySelector("#fees-modify-amount");
  const feesModifyDateInput = document.querySelector("#fees-modify-date");
  const feesModifyStatus = document.querySelector("#fees-modify-status");
  const feesModifySaveButton = document.querySelector("#fees-modify-save");

  const feesBalanceSearchIdInput = document.querySelector("#fees-balance-search-id");
  const feesBalanceSearchNameInput = document.querySelector("#fees-balance-search-name");
  const feesBalanceSearchCourseInput = document.querySelector("#fees-balance-search-course");
  const feesBalanceSearchMonthInput = document.querySelector("#fees-balance-search-month");
  const feesBalanceSearchTermInput = document.querySelector("#fees-balance-search-term");
  const feesBalanceSearchYearInput = document.querySelector("#fees-balance-search-year");
  const feesBalanceSearchButton = document.querySelector("#fees-balance-search-btn");
  const feesBalanceResetButton = document.querySelector("#fees-balance-reset-btn");
  const feesBalanceSearchStatus = document.querySelector("#fees-balance-search-status");
  const feesBalanceResults = document.querySelector("#fees-balance-results");

  const feesCompleteSearchIdInput = document.querySelector("#fees-complete-search-id");
  const feesCompleteSearchNameInput = document.querySelector("#fees-complete-search-name");
  const feesCompleteSearchCourseInput = document.querySelector("#fees-complete-search-course");
  const feesCompleteSearchMonthInput = document.querySelector("#fees-complete-search-month");
  const feesCompleteSearchTermInput = document.querySelector("#fees-complete-search-term");
  const feesCompleteSearchYearInput = document.querySelector("#fees-complete-search-year");
  const feesCompleteSearchButton = document.querySelector("#fees-complete-search-btn");
  const feesCompleteResetButton = document.querySelector("#fees-complete-reset-btn");
  const feesCompleteSearchStatus = document.querySelector("#fees-complete-search-status");
  const feesCompleteResults = document.querySelector("#fees-complete-results");

  const feesPendingSearchIdInput = document.querySelector("#fees-pending-search-id");
  const feesPendingSearchNameInput = document.querySelector("#fees-pending-search-name");
  const feesPendingSearchCourseInput = document.querySelector("#fees-pending-search-course");
  const feesPendingSearchMonthInput = document.querySelector("#fees-pending-search-month");
  const feesPendingSearchTermInput = document.querySelector("#fees-pending-search-term");
  const feesPendingSearchYearInput = document.querySelector("#fees-pending-search-year");
  const feesPendingSearchButton = document.querySelector("#fees-pending-search-btn");
  const feesPendingResetButton = document.querySelector("#fees-pending-reset-btn");
  const feesPendingSearchStatus = document.querySelector("#fees-pending-search-status");
  const feesPendingResults = document.querySelector("#fees-pending-results");

  const normalizeKey = (value) => String(value || "").trim().toUpperCase();
  const REQUIRED_FEE_TERMS = [1, 2, 3, 4];
  const parseTermFilter = (value) => {
    const parsed = Number(String(value || "").trim());
    if (!REQUIRED_FEE_TERMS.includes(parsed)) {
      return null;
    }
    return parsed;
  };

  const setStatus = (target, message, state = "") => {
    if (!target) {
      return;
    }

    target.textContent = message;
    target.classList.remove("success", "error");
    if (state) {
      target.classList.add(state);
    }
  };

  const setFeeSavingState = (isSaving) => {
    if (!feeSaveButton) {
      return;
    }

    feeSaveButton.disabled = isSaving;
    feeSaveButton.textContent = isSaving ? "Saving..." : "Save Fee";
  };

  const setFeesStatus = (message, state = "") => {
    setStatus(feesStatus, message, state);
  };

  const setFeesQuickStatus = (message, state = "") => {
    setStatus(feesQuickStatus, message, state);
  };

  const setActiveFeesQuickButton = (activeButton) => {
    feesQuickButtons.forEach((button) => {
      button.classList.toggle("active", button === activeButton);
    });
  };

  const showFeesActionPanel = async (panelKey, activeButton, statusText) => {
    const normalizedPanelKey = String(panelKey || "").trim();
    feesActionPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.feesPanel === normalizedPanelKey);
    });
    setActiveFeesQuickButton(activeButton);
    setFeesQuickStatus(statusText, "success");

    if (normalizedPanelKey === "add-fees") {
      if (feeDateInput && !feeDateInput.value) {
        feeDateInput.value = getTodayDateValue();
      }
      if (!feeReceiptInput?.value) {
        await loadNextReceiptNumber();
      }
      feesStudentIdInput?.focus();
      return;
    }
    if (normalizedPanelKey === "modify-fees") {
      feesModifySearchIdInput?.focus();
      return;
    }
    if (normalizedPanelKey === "balance-fees") {
      feesBalanceSearchIdInput?.focus();
      return;
    }
    if (normalizedPanelKey === "complete-paid-fees") {
      feesCompleteSearchIdInput?.focus();
      return;
    }
    if (normalizedPanelKey === "all-pending-fees") {
      feesPendingSearchIdInput?.focus();
    }
  };

  const fetchStudentsByFilters = async (filters = {}) => {
    const params = new URLSearchParams();
    const studentId = String(filters.student_id || "").trim();
    const studentName = String(filters.name || "").trim();
    const studentCourse = String(filters.course || "").trim();
    const joinMonth = String(filters.join_month || "").trim();
    const joinYear = String(filters.join_year || "").trim();

    if (studentId) {
      params.set("student_id", studentId);
    }
    if (studentName) {
      params.set("name", studentName);
    }
    if (studentCourse) {
      params.set("course", studentCourse);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    const query = params.toString();
    const response = await fetch(`/api/students${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to search students.");
    }
    return Array.isArray(data.students) ? data.students : [];
  };

  const fetchStudentById = async (studentId) => {
    const normalizedStudentId = normalizeKey(studentId);
    if (!normalizedStudentId) {
      throw new Error("Student ID is required.");
    }
    const students = await fetchStudentsByFilters({ student_id: normalizedStudentId });
    const student = students.find((item) => normalizeKey(item.student_id) === normalizedStudentId);
    if (!student) {
      throw new Error("Student not found.");
    }
    return student;
  };

  const autoFillRecommendedFeeAmount = async () => {
    const studentId = normalizeKey(feesStudentIdInput?.value);
    const term = Number(feeTermSelect?.value || 0);
    if (!studentId || !REQUIRED_FEE_TERMS.includes(term)) {
      return;
    }

    try {
      const response = await fetch(
        `/api/fees/recommended-amount?student_id=${encodeURIComponent(studentId)}&term=${encodeURIComponent(term)}`,
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return;
      }
      const recommendedAmount = Number(data.recommended_amount);
      if (feeAmountInput && Number.isFinite(recommendedAmount) && recommendedAmount >= 0) {
        feeAmountInput.value = String(Math.round(recommendedAmount));
      }
    } catch (error) {
      console.error(error);
    }
  };

  const clearFilterInputs = (inputs) => {
    inputs.forEach((input) => {
      if (input) {
        input.value = "";
      }
    });
  };

  const formatJoinDateForSearch = (value) => {
    if (!value) {
      return "-";
    }
    const parsed = new Date(`${String(value).split(" ")[0]}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }

    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = String(parsed.getFullYear());
    return `${day}-${month}-${year}`;
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const formatAmount = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? String(Math.round(amount)) : "0";
  };

  const formatDateForDisplay = (value) => {
    if (!value) {
      return "-";
    }
    const parsed = new Date(`${String(value).split(" ")[0]}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }
    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = String(parsed.getFullYear());
    return `${day}-${month}-${year}`;
  };

  const toDateInputValue = (value) => {
    if (!value) {
      return "";
    }
    return String(value).split(" ")[0];
  };

  const getPaidAmount = (student) => {
    const paidFromField = Number(student?.fees_paid);
    const paidFromRecords = Number(student?.fees_paid_from_records);
    const paidCandidates = [paidFromField, paidFromRecords].filter(
      (value) => Number.isFinite(value) && value >= 0,
    );
    if (!paidCandidates.length) {
      return 0;
    }
    return Math.max(...paidCandidates);
  };

  const getBalanceAmount = (student) => {
    const total = Number(student?.effective_total_fees ?? student?.course_total_fees ?? student?.total_fees);
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
    return Math.max(safeTotal - getPaidAmount(student), 0);
  };

  const getPaidTermsCount = (student) => {
    const fees = Array.isArray(student?.fees) ? student.fees : [];
    const paidTerms = new Set(
      fees
        .map((fee) => Number(fee?.term))
        .filter((term) => REQUIRED_FEE_TERMS.includes(term)),
    );
    return paidTerms.size;
  };

  const hasPaidTerm = (student, term) => {
    const termNumber = Number(term);
    if (!REQUIRED_FEE_TERMS.includes(termNumber)) {
      return false;
    }
    const fees = Array.isArray(student?.fees) ? student.fees : [];
    return fees.some((fee) => Number(fee?.term) === termNumber);
  };

  const getPendingTerms = (student) =>
    REQUIRED_FEE_TERMS.filter((term) => !hasPaidTerm(student, term));

  const getLatestPaymentDate = (student) => {
    const fees = Array.isArray(student?.fees) ? student.fees : [];
    if (!fees.length) {
      return "";
    }

    const latest = fees
      .map((fee) => String(fee?.payment_date || ""))
      .filter(Boolean)
      .sort()
      .at(-1);

    return latest || "";
  };

  const setFeeModifyLoadingState = (isLoading) => {
    if (!feesModifyLoadButton) {
      return;
    }
    feesModifyLoadButton.disabled = isLoading;
    feesModifyLoadButton.textContent = isLoading ? "Loading..." : "Load Fee";
  };

  const setFeeModifySavingState = (isSaving) => {
    if (!feesModifySaveButton) {
      return;
    }
    feesModifySaveButton.disabled = isSaving;
    feesModifySaveButton.textContent = isSaving ? "Updating..." : "Update Fee";
  };

  const renderFeesSummaryTable = (target, students, emptyMessage) => {
    if (!target) {
      return;
    }

    if (!students.length) {
      target.innerHTML = `<div class="fees-result-empty">${escapeHtml(emptyMessage)}</div>`;
      return;
    }

    const rows = students
      .map((student) => {
        const totalFees = Number((student.effective_total_fees ?? student.course_total_fees ?? student.total_fees) || 0);
        const paidAmount = getPaidAmount(student);
        const balanceAmount = getBalanceAmount(student);
        const paidTermsCount = getPaidTermsCount(student);
        const latestPaymentDate = getLatestPaymentDate(student);
        return `
          <tr>
            <td>${escapeHtml(student.student_id)}</td>
            <td>${escapeHtml(student.full_name)}</td>
            <td>${escapeHtml(student.course || "-")}</td>
            <td>${escapeHtml(formatAmount(totalFees))}</td>
            <td>${escapeHtml(formatAmount(paidAmount))}</td>
            <td>${escapeHtml(formatAmount(balanceAmount))}</td>
            <td>${escapeHtml(paidTermsCount)} / 4</td>
            <td>${escapeHtml(formatDateForDisplay(latestPaymentDate || student.joining_date || student.created_at))}</td>
          </tr>
        `;
      })
      .join("");

    target.innerHTML = `
      <table class="fees-results-table">
        <thead>
          <tr>
            <th>Student ID</th>
            <th>Name</th>
            <th>Course</th>
            <th>Total Fees</th>
            <th>Paid</th>
            <th>Balance</th>
            <th>Terms Paid</th>
            <th>Last Payment</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  };

  const renderPendingFeesTable = (target, students, emptyMessage) => {
    if (!target) {
      return;
    }

    if (!students.length) {
      target.innerHTML = `<div class="fees-result-empty">${escapeHtml(emptyMessage)}</div>`;
      return;
    }

    const rows = students
      .map((student) => {
        const pendingTerms = getPendingTerms(student);
        const pendingTermsText = pendingTerms.length
          ? pendingTerms.map((term) => `Term ${term}`).join(", ")
          : "-";
        const pendingCount = pendingTerms.length;
        const pendingAmount = getBalanceAmount(student);
        const latestPaymentDate = getLatestPaymentDate(student);

        return `
          <tr>
            <td>${escapeHtml(student.student_id)}</td>
            <td>${escapeHtml(student.full_name)}</td>
            <td>${escapeHtml(student.course || "-")}</td>
            <td>${escapeHtml(pendingTermsText)}</td>
            <td>${escapeHtml(String(pendingCount))}</td>
            <td>${escapeHtml(formatAmount(pendingAmount))}</td>
            <td>${escapeHtml(formatDateForDisplay(latestPaymentDate || student.joining_date || student.created_at))}</td>
          </tr>
        `;
      })
      .join("");

    target.innerHTML = `
      <table class="fees-results-table">
        <thead>
          <tr>
            <th>Student ID</th>
            <th>Name</th>
            <th>Course</th>
            <th>Pending Terms</th>
            <th>Terms Pending</th>
            <th>Pending Amount</th>
            <th>Last Payment</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  };

  let matchedStudents = [];
  let matchedModifyStudents = [];
  let loadedModifyReceiptNumber = "";
  let loadedModifyStudentId = "";

  const resetAddSearchResults = () => {
    matchedStudents = [];
    if (feesAddSearchResults) {
      feesAddSearchResults.innerHTML = '<option value="">Select student</option>';
    }
  };

  const applySelectedAddStudent = () => {
    const selectedStudentId = normalizeKey(feesAddSearchResults?.value);
    if (!selectedStudentId) {
      return;
    }
    const selectedStudent = matchedStudents.find(
      (student) => normalizeKey(student.student_id) === selectedStudentId,
    );
    if (!selectedStudent) {
      setStatus(feesAddSearchStatus, "Selected student not found in current results.", "error");
      return;
    }
    if (feesStudentIdInput) {
      feesStudentIdInput.value = normalizeKey(selectedStudent.student_id);
    }
    setStatus(feesAddSearchStatus, `Selected ${normalizeKey(selectedStudent.student_id)}.`, "success");
    autoFillRecommendedFeeAmount();
  };

  const resetModifySearchResults = () => {
    matchedModifyStudents = [];
    if (feesModifySearchResults) {
      feesModifySearchResults.innerHTML = '<option value="">Select student</option>';
    }
  };

  const applySelectedModifyStudent = () => {
    const selectedStudentId = normalizeKey(feesModifySearchResults?.value);
    if (!selectedStudentId) {
      return;
    }
    const selectedStudent = matchedModifyStudents.find(
      (student) => normalizeKey(student.student_id) === selectedStudentId,
    );
    if (!selectedStudent) {
      setStatus(feesModifySearchStatus, "Selected student not found in current results.", "error");
      return;
    }

    if (feesModifyStudentIdInput) {
      feesModifyStudentIdInput.value = normalizeKey(selectedStudent.student_id);
    }
    loadedModifyStudentId = "";
    loadedModifyReceiptNumber = "";
    setStatus(
      feesModifySearchStatus,
      `Selected ${normalizeKey(selectedStudent.student_id)}. Enter receipt number and load fee.`,
      "success",
    );
  };

  feesAddSearchButton?.addEventListener("click", async () => {
    feesAddSearchButton.disabled = true;
    feesAddSearchButton.textContent = "Searching...";
    setStatus(feesAddSearchStatus, "Searching students...");

    try {
      const selectedTerm = parseTermFilter(feesAddSearchTermInput?.value);
      const students = await fetchStudentsByFilters({
        student_id: feesAddSearchIdInput?.value || "",
        name: feesAddSearchNameInput?.value || "",
        course: feesAddSearchCourseInput?.value || "",
        join_month: feesAddSearchMonthInput?.value || "",
        join_year: feesAddSearchYearInput?.value || "",
      });
      matchedStudents = students.filter((student) => {
        if (!selectedTerm) {
          return true;
        }
        return hasPaidTerm(student, selectedTerm);
      });

      resetAddSearchResults();
      matchedStudents.forEach((student) => {
        const studentId = normalizeKey(student.student_id);
        const fullName = String(student.full_name || "").trim();
        const course = String(student.course || "").trim();
        const joiningDate = formatJoinDateForSearch(student.joining_date || student.created_at);
        const labelParts = [`${studentId} - ${fullName}`];
        if (course) {
          labelParts.push(`(${course})`);
        }
        labelParts.push(`Joined ${joiningDate}`);
        feesAddSearchResults?.add(new Option(labelParts.join(" "), studentId));
      });

      if (!matchedStudents.length) {
        setStatus(
          feesAddSearchStatus,
          selectedTerm
            ? `No students found for current filters with Term ${selectedTerm}.`
            : "No students found for current filters.",
          "error",
        );
        return;
      }

      if (matchedStudents.length === 1 && feesAddSearchResults) {
        feesAddSearchResults.value = normalizeKey(matchedStudents[0].student_id);
        applySelectedAddStudent();
        return;
      }

      setStatus(
        feesAddSearchStatus,
        `Found ${matchedStudents.length} students. Select one from results.`,
        "success",
      );
    } catch (error) {
      resetAddSearchResults();
      setStatus(feesAddSearchStatus, error.message || "Failed to search students.", "error");
    } finally {
      feesAddSearchButton.disabled = false;
      feesAddSearchButton.textContent = "Search";
    }
  });

  feesAddSearchResetButton?.addEventListener("click", () => {
    clearFilterInputs([
      feesAddSearchIdInput,
      feesAddSearchNameInput,
      feesAddSearchCourseInput,
      feesAddSearchMonthInput,
      feesAddSearchTermInput,
      feesAddSearchYearInput,
    ]);
    resetAddSearchResults();
    setStatus(feesAddSearchStatus, "Search by ID, name, course, month, term, or year.");
  });

  feesAddSearchResults?.addEventListener("change", () => {
    applySelectedAddStudent();
  });

  feesModifySearchButton?.addEventListener("click", async () => {
    feesModifySearchButton.disabled = true;
    feesModifySearchButton.textContent = "Searching...";
    setStatus(feesModifySearchStatus, "Searching students...");

    try {
      matchedModifyStudents = await fetchStudentsByFilters({
        student_id: feesModifySearchIdInput?.value || "",
        name: feesModifySearchNameInput?.value || "",
        course: feesModifySearchCourseInput?.value || "",
        join_month: feesModifySearchMonthInput?.value || "",
        join_year: feesModifySearchYearInput?.value || "",
      });

      resetModifySearchResults();
      matchedModifyStudents.forEach((student) => {
        const studentId = normalizeKey(student.student_id);
        const fullName = String(student.full_name || "").trim();
        const course = String(student.course || "").trim();
        const joiningDate = formatJoinDateForSearch(student.joining_date || student.created_at);
        const labelParts = [`${studentId} - ${fullName}`];
        if (course) {
          labelParts.push(`(${course})`);
        }
        labelParts.push(`Joined ${joiningDate}`);
        feesModifySearchResults?.add(new Option(labelParts.join(" "), studentId));
      });

      if (!matchedModifyStudents.length) {
        setStatus(feesModifySearchStatus, "No students found for current filters.", "error");
        return;
      }

      if (matchedModifyStudents.length === 1 && feesModifySearchResults) {
        feesModifySearchResults.value = normalizeKey(matchedModifyStudents[0].student_id);
        applySelectedModifyStudent();
        return;
      }

      setStatus(
        feesModifySearchStatus,
        `Found ${matchedModifyStudents.length} students. Select one from results.`,
        "success",
      );
    } catch (error) {
      resetModifySearchResults();
      setStatus(feesModifySearchStatus, error.message || "Failed to search students.", "error");
    } finally {
      feesModifySearchButton.disabled = false;
      feesModifySearchButton.textContent = "Search";
    }
  });

  feesModifySearchResetButton?.addEventListener("click", () => {
    clearFilterInputs([
      feesModifySearchIdInput,
      feesModifySearchNameInput,
      feesModifySearchCourseInput,
      feesModifySearchMonthInput,
      feesModifySearchYearInput,
    ]);
    resetModifySearchResults();
    setStatus(feesModifySearchStatus, "Search by ID, name, course, month, or year.");
  });

  feesModifySearchResults?.addEventListener("change", () => {
    applySelectedModifyStudent();
  });

  feesStudentIdInput?.addEventListener("change", async () => {
    await autoFillRecommendedFeeAmount();
  });

  feeTermSelect?.addEventListener("change", async () => {
    await autoFillRecommendedFeeAmount();
  });

  feesModifyStudentIdInput?.addEventListener("input", () => {
    loadedModifyStudentId = "";
    loadedModifyReceiptNumber = "";
  });

  feesModifyReceiptInput?.addEventListener("input", () => {
    loadedModifyReceiptNumber = "";
  });

  feesModifyLoadButton?.addEventListener("click", async () => {
    const studentId = normalizeKey(feesModifyStudentIdInput?.value);
    const receiptNumber = normalizeKey(feesModifyReceiptInput?.value);
    if (!studentId || !receiptNumber) {
      setStatus(feesModifyStatus, "Student ID and Receipt Number are required.", "error");
      return;
    }

    setFeeModifyLoadingState(true);
    setStatus(feesModifyStatus, "Loading fee details...");
    try {
      const student = await fetchStudentById(studentId);
      const fees = Array.isArray(student.fees) ? student.fees : [];
      const fee = fees.find((item) => normalizeKey(item.receipt_number) === receiptNumber);
      if (!fee) {
        throw new Error("Fee record not found for this student and receipt.");
      }

      loadedModifyStudentId = studentId;
      loadedModifyReceiptNumber = receiptNumber;
      if (feesModifyTermInput) {
        feesModifyTermInput.value = String(Number(fee.term) || "");
      }
      if (feesModifyAmountInput) {
        feesModifyAmountInput.value = String(Math.round(Number(fee.amount || 0)));
      }
      if (feesModifyDateInput) {
        feesModifyDateInput.value = toDateInputValue(fee.payment_date);
      }
      setStatus(feesModifyStatus, `Loaded ${receiptNumber}. You can update now.`, "success");
    } catch (error) {
      loadedModifyStudentId = "";
      loadedModifyReceiptNumber = "";
      setStatus(feesModifyStatus, error.message || "Failed to load fee.", "error");
    } finally {
      setFeeModifyLoadingState(false);
    }
  });

  feesModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const studentId = normalizeKey(feesModifyStudentIdInput?.value);
    const receiptNumber = normalizeKey(feesModifyReceiptInput?.value);
    const term = Number(feesModifyTermInput?.value || 0);
    const amount = Number(feesModifyAmountInput?.value || 0);
    const paymentDate = feesModifyDateInput?.value || "";

    if (!studentId || !receiptNumber) {
      setStatus(feesModifyStatus, "Student ID and Receipt Number are required.", "error");
      return;
    }
    if (loadedModifyStudentId !== studentId || loadedModifyReceiptNumber !== receiptNumber) {
      setStatus(feesModifyStatus, "Load fee details first, then update.", "error");
      return;
    }
    if (!REQUIRED_FEE_TERMS.includes(term)) {
      setStatus(feesModifyStatus, "Select a valid term (Term 1 to Term 4).", "error");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setStatus(feesModifyStatus, "Fee amount must be greater than 0.", "error");
      return;
    }
    if (!paymentDate) {
      setStatus(feesModifyStatus, "Date is required.", "error");
      return;
    }

    setFeeModifySavingState(true);
    try {
      const response = await fetch(`/api/fees/${encodeURIComponent(receiptNumber)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          term,
          amount,
          payment_date: paymentDate,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update fee.");
      }

      setStatus(feesModifyStatus, `Fee ${receiptNumber} updated successfully.`, "success");
    } catch (error) {
      setStatus(feesModifyStatus, error.message || "Failed to update fee.", "error");
    } finally {
      setFeeModifySavingState(false);
    }
  });

  const runFeesSummarySearch = async (config) => {
    const {
      searchButton,
      statusTarget,
      resultsTarget,
      filters,
      studentPredicate,
      sortStudents,
      successMessage,
      emptyMessage,
    } = config;

    if (!searchButton) {
      return;
    }

    searchButton.disabled = true;
    searchButton.textContent = "Searching...";
    setStatus(statusTarget, "Searching students...");

    try {
      const students = await fetchStudentsByFilters(filters);
      let filteredStudents = students.filter(studentPredicate);
      if (typeof sortStudents === "function") {
        filteredStudents = filteredStudents.sort(sortStudents);
      }

      renderFeesSummaryTable(resultsTarget, filteredStudents, emptyMessage);
      if (!filteredStudents.length) {
        setStatus(statusTarget, emptyMessage, "error");
        return;
      }

      setStatus(statusTarget, `${successMessage} (${filteredStudents.length}).`, "success");
    } catch (error) {
      renderFeesSummaryTable(resultsTarget, [], "Failed to load student records.");
      setStatus(statusTarget, error.message || "Failed to search students.", "error");
    } finally {
      searchButton.disabled = false;
      searchButton.textContent = "Search";
    }
  };

  const runBalanceFeesSearch = async () => {
    const selectedTerm = parseTermFilter(feesBalanceSearchTermInput?.value);
    await runFeesSummarySearch({
      searchButton: feesBalanceSearchButton,
      statusTarget: feesBalanceSearchStatus,
      resultsTarget: feesBalanceResults,
      filters: {
        student_id: feesBalanceSearchIdInput?.value || "",
        name: feesBalanceSearchNameInput?.value || "",
        course: feesBalanceSearchCourseInput?.value || "",
        join_month: feesBalanceSearchMonthInput?.value || "",
        join_year: feesBalanceSearchYearInput?.value || "",
      },
      studentPredicate: (student) => {
        if (selectedTerm) {
          return !hasPaidTerm(student, selectedTerm);
        }
        return getBalanceAmount(student) > 0.009;
      },
      sortStudents: (left, right) => getBalanceAmount(right) - getBalanceAmount(left),
      successMessage: selectedTerm
        ? `Showing students with pending Term ${selectedTerm}`
        : "Showing students with balance fees",
      emptyMessage: selectedTerm
        ? `No students with pending Term ${selectedTerm} found.`
        : "No students with pending fees found.",
    });
  };

  const runCompleteFeesSearch = async () => {
    const selectedTerm = parseTermFilter(feesCompleteSearchTermInput?.value);
    await runFeesSummarySearch({
      searchButton: feesCompleteSearchButton,
      statusTarget: feesCompleteSearchStatus,
      resultsTarget: feesCompleteResults,
      filters: {
        student_id: feesCompleteSearchIdInput?.value || "",
        name: feesCompleteSearchNameInput?.value || "",
        course: feesCompleteSearchCourseInput?.value || "",
        join_month: feesCompleteSearchMonthInput?.value || "",
        join_year: feesCompleteSearchYearInput?.value || "",
      },
      studentPredicate: (student) => {
        if (selectedTerm) {
          return hasPaidTerm(student, selectedTerm);
        }
        return getBalanceAmount(student) <= 0.009;
      },
      sortStudents: (left, right) => getPaidAmount(right) - getPaidAmount(left),
      successMessage: selectedTerm
        ? `Showing students who paid Term ${selectedTerm}`
        : "Showing students with fully paid fees",
      emptyMessage: selectedTerm
        ? `No students found who paid Term ${selectedTerm}.`
        : "No fully paid students found for current filters.",
    });
  };

  const runAllPendingFeesSearch = async () => {
    if (!feesPendingSearchButton) {
      return;
    }
    const selectedTerm = parseTermFilter(feesPendingSearchTermInput?.value);
    feesPendingSearchButton.disabled = true;
    feesPendingSearchButton.textContent = "Searching...";
    setStatus(feesPendingSearchStatus, "Searching students...");

    try {
      const students = await fetchStudentsByFilters({
        student_id: feesPendingSearchIdInput?.value || "",
        name: feesPendingSearchNameInput?.value || "",
        course: feesPendingSearchCourseInput?.value || "",
        join_month: feesPendingSearchMonthInput?.value || "",
        join_year: feesPendingSearchYearInput?.value || "",
      });
      const filteredStudents = students
        .filter((student) => {
          if (selectedTerm) {
            return !hasPaidTerm(student, selectedTerm);
          }
          return getPendingTerms(student).length > 0;
        })
        .sort((left, right) => getPendingTerms(right).length - getPendingTerms(left).length);

      renderPendingFeesTable(
        feesPendingResults,
        filteredStudents,
        selectedTerm
          ? `No students with pending Term ${selectedTerm} found.`
          : "No students with pending terms found.",
      );

      if (!filteredStudents.length) {
        setStatus(
          feesPendingSearchStatus,
          selectedTerm
            ? `No students with pending Term ${selectedTerm} found.`
            : "No students with pending terms found.",
          "error",
        );
        return;
      }

      setStatus(
        feesPendingSearchStatus,
        selectedTerm
          ? `Showing students with pending Term ${selectedTerm} (${filteredStudents.length}).`
          : `Showing students with pending terms (${filteredStudents.length}).`,
        "success",
      );
    } catch (error) {
      renderPendingFeesTable(feesPendingResults, [], "Failed to load pending fee records.");
      setStatus(feesPendingSearchStatus, error.message || "Failed to search students.", "error");
    } finally {
      feesPendingSearchButton.disabled = false;
      feesPendingSearchButton.textContent = "Search";
    }
  };

  feesBalanceSearchButton?.addEventListener("click", async () => {
    await runBalanceFeesSearch();
  });

  feesBalanceResetButton?.addEventListener("click", () => {
    clearFilterInputs([
      feesBalanceSearchIdInput,
      feesBalanceSearchNameInput,
      feesBalanceSearchCourseInput,
      feesBalanceSearchMonthInput,
      feesBalanceSearchTermInput,
      feesBalanceSearchYearInput,
    ]);
    renderFeesSummaryTable(feesBalanceResults, [], "Search to view pending fee records.");
    setStatus(feesBalanceSearchStatus, "Search and view students with pending fees (optionally by term).");
  });

  feesCompleteSearchButton?.addEventListener("click", async () => {
    await runCompleteFeesSearch();
  });

  feesCompleteResetButton?.addEventListener("click", () => {
    clearFilterInputs([
      feesCompleteSearchIdInput,
      feesCompleteSearchNameInput,
      feesCompleteSearchCourseInput,
      feesCompleteSearchMonthInput,
      feesCompleteSearchTermInput,
      feesCompleteSearchYearInput,
    ]);
    renderFeesSummaryTable(feesCompleteResults, [], "Search to view fully paid records.");
    setStatus(feesCompleteSearchStatus, "Search and view students with fully paid fees (or by specific term).");
  });

  feesPendingSearchButton?.addEventListener("click", async () => {
    await runAllPendingFeesSearch();
  });

  feesPendingResetButton?.addEventListener("click", () => {
    clearFilterInputs([
      feesPendingSearchIdInput,
      feesPendingSearchNameInput,
      feesPendingSearchCourseInput,
      feesPendingSearchMonthInput,
      feesPendingSearchTermInput,
      feesPendingSearchYearInput,
    ]);
    renderPendingFeesTable(feesPendingResults, [], "Search to view all pending fee terms.");
    setStatus(feesPendingSearchStatus, "Search and view all pending term fees.");
  });

  feesActionAddButton?.addEventListener("click", async () => {
    await showFeesActionPanel("add-fees", feesActionAddButton, "Add fees form is open.");
  });

  feesActionModifyButton?.addEventListener("click", async () => {
    await showFeesActionPanel("modify-fees", feesActionModifyButton, "Modify fees form is open.");
  });

  feesActionBalanceButton?.addEventListener("click", async () => {
    await showFeesActionPanel("balance-fees", feesActionBalanceButton, "View balance fees is open.");
  });

  feesActionCompleteButton?.addEventListener("click", async () => {
    await showFeesActionPanel(
      "complete-paid-fees",
      feesActionCompleteButton,
      "Complete paid fees is open.",
    );
  });

  feesActionPendingButton?.addEventListener("click", async () => {
    await showFeesActionPanel(
      "all-pending-fees",
      feesActionPendingButton,
      "All pending fees is open.",
    );
  });

  resetAddSearchResults();
  resetModifySearchResults();
  if (feeDateInput && !feeDateInput.value) {
    feeDateInput.value = getTodayDateValue();
  }
  loadNextReceiptNumber();
  setFeesQuickStatus("Choose an action.");

  feesForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setFeeSavingState(true);

    try {
      if (!feeReceiptInput?.value) {
        await loadNextReceiptNumber();
      }

      const payload = {
        receipt_number: feeReceiptInput?.value || null,
        student_id: feesStudentIdInput?.value || "",
        term: Number(feeTermSelect?.value || 0),
        amount: Number(feeAmountInput?.value || 0),
        payment_date: feeDateInput?.value || "",
      };

      const response = await fetch("/api/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save fee.");
      }

      setFeesStatus(
        `Fee saved. Receipt ${data.receipt_number} for ${data.student_id} (Term ${data.term}).`,
        "success",
      );

      if (feeTermSelect) {
        feeTermSelect.value = "";
      }
      if (feeAmountInput) {
        feeAmountInput.value = "";
      }
      if (feeDateInput) {
        feeDateInput.value = getTodayDateValue();
      }
      await loadNextReceiptNumber();
    } catch (error) {
      setFeesStatus(error.message || "Failed to save fee.", "error");
    } finally {
      setFeeSavingState(false);
    }
  });
}

const showStudentFiltersForm = document.querySelector("#show-student-filters");
if (showStudentFiltersForm) {
  const showStudentIdFilter = document.querySelector("#filter-student-id");
  const showStudentNameFilter = document.querySelector("#filter-student-name");
  const showStudentCourseFilter = document.querySelector("#filter-student-course");
  const showStudentMonthFilter = document.querySelector("#filter-join-month");
  const showStudentYearFilter = document.querySelector("#filter-join-year");
  const showStudentSearchButton = document.querySelector("#show-student-search-btn");
  const showStudentResetButton = document.querySelector("#show-student-reset-btn");
  const showStudentStatus = document.querySelector("#show-student-status");
  const showStudentResults = document.querySelector("#show-student-results");
  let latestStudents = [];

  const setShowStudentStatus = (message, state = "") => {
    if (!showStudentStatus) {
      return;
    }

    showStudentStatus.textContent = message;
    showStudentStatus.classList.remove("success", "error");
    if (state) {
      showStudentStatus.classList.add(state);
    }
  };

  const setSearchState = (isLoading) => {
    if (!showStudentSearchButton) {
      return;
    }

    showStudentSearchButton.disabled = isLoading;
    showStudentSearchButton.textContent = isLoading ? "Searching..." : "Search";
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const formatDateForDisplay = (value) => {
    if (!value) {
      return "-";
    }

    const isoCandidate = String(value).split(" ")[0];
    const date = new Date(`${isoCandidate}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
      return String(value);
    }

    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const yyyy = date.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  };

  const toDateInputValue = (value) => {
    if (!value) {
      return "";
    }
    return String(value).split(" ")[0];
  };

  const buildTermOptions = (selectedTerm) => {
    const safeTerm = Number(selectedTerm);
    return [1, 2, 3, 4]
      .map((term) => `<option value="${term}"${safeTerm === term ? " selected" : ""}>Term ${term}</option>`)
      .join("");
  };

  const buildModeOptions = (selectedMode) => {
    const safeMode = String(selectedMode || "").trim().toLowerCase();
    return ["Online", "Offline", "Online & Offline"]
      .map((mode) => `<option value="${mode}"${safeMode === mode.toLowerCase() ? " selected" : ""}>${mode}</option>`)
      .join("");
  };

  const formatTermForDisplay = (value) => {
    const parsed = Number(value);
    return [1, 2, 3, 4].includes(parsed) ? `Term ${parsed}` : "-";
  };

  const closeAllEditPanels = () => {
    showStudentResults?.querySelectorAll(".student-edit-panel").forEach((panel) => {
      panel.classList.add("hidden");
    });
  };

  const toggleStudentEditPanel = (studentId) => {
    if (!showStudentResults) {
      return;
    }

    const normalizedStudentId = String(studentId || "").trim().toUpperCase();
    const panels = Array.from(showStudentResults.querySelectorAll(".student-edit-panel"));
    const targetPanel = panels.find(
      (panel) => String(panel.dataset.editPanelFor || "").trim().toUpperCase() === normalizedStudentId,
    );

    if (!targetPanel) {
      setShowStudentStatus("Edit form not found for selected student.", "error");
      return;
    }

    const isAlreadyOpen = !targetPanel.classList.contains("hidden");
    closeAllEditPanels();
    if (isAlreadyOpen) {
      return;
    }

    targetPanel.classList.remove("hidden");
    targetPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const renderStudentResults = (students) => {
    if (!showStudentResults) {
      return;
    }

    if (!students.length) {
      showStudentResults.innerHTML = '<div class="empty-state">No students found for current filters.</div>';
      return;
    }

    const rows = students
      .map((student) => {
        const totalFees = Math.round(Number((student.effective_total_fees ?? student.course_total_fees ?? student.total_fees) || 0));
        const feesPaid = Math.round(Number(student.fees_paid || 0));
        const feesPaidFromReceipts = Math.round(Number(student.fees_paid_from_records || 0));
        const joinedOn = formatDateForDisplay(student.joining_date || student.created_at);
        return `
          <tr>
            <td>${escapeHtml(student.student_id)}</td>
            <td>${escapeHtml(student.full_name)}</td>
            <td>${escapeHtml(student.course || "-")}</td>
            <td>${escapeHtml(student.phone || "-")}</td>
            <td>${escapeHtml(student.mode || "-")}</td>
            <td>${escapeHtml(joinedOn)}</td>
            <td>${escapeHtml(String(totalFees))}</td>
            <td>${escapeHtml(String(feesPaid))}</td>
            <td>${escapeHtml(formatTermForDisplay(student.term_fees))}</td>
            <td>${escapeHtml(String(feesPaidFromReceipts))}</td>
          </tr>
        `;
      })
      .join("");

    showStudentResults.innerHTML = `
      <div class="fees-results-table-wrap">
        <table class="fees-results-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Course</th>
              <th>Phone</th>
              <th>Mode</th>
              <th>Joined</th>
              <th>Total Fees</th>
              <th>Fees Paid</th>
              <th>Term Fees</th>
              <th>Paid (Receipts)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  };

  const loadStudents = async () => {
    const params = new URLSearchParams();
    const studentId = (showStudentIdFilter?.value || "").trim();
    const studentName = (showStudentNameFilter?.value || "").trim();
    const studentCourse = (showStudentCourseFilter?.value || "").trim();
    const joinMonth = (showStudentMonthFilter?.value || "").trim();
    const joinYear = (showStudentYearFilter?.value || "").trim();

    if (studentId) {
      params.set("student_id", studentId);
    }
    if (studentName) {
      params.set("name", studentName);
    }
    if (studentCourse) {
      params.set("course", studentCourse);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    setSearchState(true);
    setShowStudentStatus("Loading students...", "");

    try {
      const query = params.toString();
      const response = await fetch(`/api/students${query ? `?${query}` : ""}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to load students.");
      }

      const students = Array.isArray(data.students) ? data.students : [];
      latestStudents = students;
      renderStudentResults(students);
      setShowStudentStatus(`Showing ${students.length} student(s).`, "success");
    } catch (error) {
      latestStudents = [];
      renderStudentResults([]);
      setShowStudentStatus(error.message || "Failed to load students.", "error");
    } finally {
      setSearchState(false);
    }
  };

  const editStudent = (studentId) => {
    const student = latestStudents.find(
      (item) => String(item.student_id || "").toUpperCase() === String(studentId).toUpperCase(),
    );
    if (!student) {
      setShowStudentStatus("Selected student record not found.", "error");
      return;
    }

    toggleStudentEditPanel(studentId);
  };

  const removeStudent = async (studentId) => {
    const shouldDelete = window.confirm(
      `Delete ${studentId}? This will also delete all fee records for this student.`,
    );
    if (!shouldDelete) {
      return;
    }

    try {
      const response = await fetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to delete student.");
      }

      setShowStudentStatus(`Student ${studentId} deleted successfully.`, "success");
      await loadStudents();
    } catch (error) {
      setShowStudentStatus(error.message || "Failed to delete student.", "error");
    }
  };

  showStudentResults?.addEventListener("click", async (event) => {
    const actionButton = event.target.closest("button[data-action][data-student-id]");
    const cancelEditButton = event.target.closest("button[data-edit-cancel][data-student-id]");

    if (cancelEditButton) {
      const cancelStudentId = (cancelEditButton.dataset.studentId || "").trim();
      if (cancelStudentId) {
        toggleStudentEditPanel(cancelStudentId);
      }
      return;
    }

    if (!actionButton) {
      return;
    }

    const studentId = (actionButton.dataset.studentId || "").trim();
    const action = actionButton.dataset.action || "";
    if (!studentId || !action) {
      return;
    }

    if (action === "edit") {
      editStudent(studentId);
      return;
    }

    if (action === "delete") {
      await removeStudent(studentId);
    }
  });

  showStudentResults?.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (target.name !== "course") {
      return;
    }

    const editForm = target.closest("form.student-edit-form");
    if (!editForm) {
      return;
    }

    const plan = findCoursePlanByName(target.value || "");
    const durationInput = editForm.querySelector('input[name="course_duration_display"]');
    if (durationInput instanceof HTMLInputElement) {
      durationInput.value = String(plan?.duration || "");
    }

    const totalFeesInput = editForm.querySelector('input[name="total_fees"]');
    if (totalFeesInput instanceof HTMLInputElement && plan) {
      totalFeesInput.value = String(parseAmount(plan.total_fees));
    }
  });

  showStudentResults?.addEventListener("submit", async (event) => {
    const editForm = event.target.closest("form.student-edit-form");
    if (!editForm) {
      return;
    }

    event.preventDefault();

    const studentId = String(editForm.dataset.studentId || "").trim();
    if (!studentId) {
      setShowStudentStatus("Student ID is missing for update.", "error");
      return;
    }

    const editQualificationField = editForm.querySelector('[name="qualification"]');
    const editQualificationOtherField = editForm.querySelector('input[name="qualification_other"]');
    const editQualification = editQualificationField instanceof HTMLSelectElement
      ? getQualificationFieldValue(editQualificationField, editQualificationOtherField)
      : (editQualificationField?.value || "").trim();

    const payload = {
      full_name: (editForm.querySelector('input[name="full_name"]')?.value || "").trim(),
      email: (editForm.querySelector('input[name="email"]')?.value || "").trim(),
      phone: (editForm.querySelector('input[name="phone"]')?.value || "").trim(),
      course: (editForm.querySelector('input[name="course"]')?.value || "").trim(),
      timings: (editForm.querySelector('[name="timings"]')?.value || "").trim(),
      qualification: editQualification,
      mode: (editForm.querySelector('[name="mode"]')?.value || "").trim(),
      total_fees: Number((editForm.querySelector('input[name="total_fees"]')?.value || "").trim()),
      fees_paid: Number((editForm.querySelector('input[name="fees_paid"]')?.value || "").trim()),
      term_fees: Number((editForm.querySelector('[name="term_fees"]')?.value || "").trim()) || 1,
      address: (editForm.querySelector('textarea[name="address"]')?.value || "").trim(),
    };
    if (
      !Number.isFinite(payload.total_fees) ||
      !Number.isFinite(payload.fees_paid) ||
      payload.total_fees < 0 ||
      payload.fees_paid < 0
    ) {
      setShowStudentStatus("Total fees and fees paid must be valid non-negative numbers.", "error");
      return;
    }
    if (![1, 2, 3, 4].includes(payload.term_fees)) {
      setShowStudentStatus("Select a valid term fee option (Term 1 to Term 4).", "error");
      return;
    }
    if (payload.fees_paid > payload.total_fees) {
      setShowStudentStatus("Fees paid cannot be greater than total fees.", "error");
      return;
    }

    const feeRows = Array.from(editForm.querySelectorAll("tr[data-fee-receipt]"));
    const feeUpdates = [];

    for (const row of feeRows) {
      const receiptNumber = String(row.dataset.feeReceipt || "").trim();
      const term = Number(row.querySelector('select[name="term"]')?.value || "");
      const amount = Number(row.querySelector('input[name="amount"]')?.value || "");
      const paymentDate = (row.querySelector('input[name="payment_date"]')?.value || "").trim();

      if (!receiptNumber) {
        setShowStudentStatus("Fee receipt number is missing in edit form.", "error");
        return;
      }
      if (![1, 2, 3, 4].includes(term)) {
        setShowStudentStatus(`Invalid term selected for receipt ${receiptNumber}.`, "error");
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        setShowStudentStatus(`Amount must be greater than 0 for receipt ${receiptNumber}.`, "error");
        return;
      }
      if (!paymentDate) {
        setShowStudentStatus(`Payment date is required for receipt ${receiptNumber}.`, "error");
        return;
      }

      feeUpdates.push({
        receipt_number: receiptNumber,
        term,
        amount,
        payment_date: paymentDate,
      });
    }

    const saveButton = editForm.querySelector('button[type="submit"]');
    const originalSaveText = saveButton?.textContent || "Save Changes";
    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = "Saving...";
    }

    try {
      const studentResponse = await fetch(`/api/students/${encodeURIComponent(studentId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const studentData = await studentResponse.json().catch(() => ({}));
      if (!studentResponse.ok) {
        throw new Error(studentData.detail || "Failed to update student.");
      }

      for (const feeUpdate of feeUpdates) {
        const feeResponse = await fetch(`/api/fees/${encodeURIComponent(feeUpdate.receipt_number)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            term: feeUpdate.term,
            amount: feeUpdate.amount,
            payment_date: feeUpdate.payment_date,
          }),
        });
        const feeData = await feeResponse.json().catch(() => ({}));
        if (!feeResponse.ok) {
          throw new Error(feeData.detail || `Failed to update fee ${feeUpdate.receipt_number}.`);
        }
      }

      closeAllEditPanels();
      setShowStudentStatus(`Student ${studentId} updated successfully.`, "success");
      await loadStudents();
    } catch (error) {
      setShowStudentStatus(error.message || "Failed to update student details.", "error");
    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = originalSaveText;
      }
    }
  });

  showStudentFiltersForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadStudents();
  });

  showStudentResetButton?.addEventListener("click", async () => {
    showStudentFiltersForm.reset();
    await loadStudents();
  });

  document.addEventListener("show-student-view-opened", () => {
    loadStudents();
  });
}

const studentFullDetailsFiltersForm = document.querySelector("#student-full-details-filters");
if (studentFullDetailsFiltersForm) {
  const studentFullQueryInput = document.querySelector("#student-full-filter-query");
  const studentFullCourseInput = document.querySelector("#student-full-filter-course");
  const studentFullModeInput = document.querySelector("#student-full-filter-mode");
  const studentFullMonthInput = document.querySelector("#student-full-filter-month");
  const studentFullYearInput = document.querySelector("#student-full-filter-year");
  const studentFullSearchButton = document.querySelector("#student-full-search-btn");
  const studentFullResetButton = document.querySelector("#student-full-reset-btn");
  const studentFullStatus = document.querySelector("#student-full-status");
  const studentFullResults = document.querySelector("#student-full-results");

  const normalizeText = (value) => String(value || "").trim().toLowerCase();
  const normalizeId = (value) => String(value || "").trim().toUpperCase();

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const formatDateForDisplay = (value) => {
    if (!value) {
      return "-";
    }

    const isoCandidate = String(value).split(" ")[0];
    const parsed = new Date(`${isoCandidate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }

    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = parsed.getFullYear();
    return `${day}-${month}-${year}`;
  };

  const formatTermForDisplay = (value) => {
    const term = Number(value);
    return [1, 2, 3, 4].includes(term) ? `Term ${term}` : "-";
  };

  const getSafeAmount = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : 0;
  };

  const getPaidFromReceipts = (student) => {
    const fromRecords = Number(student?.fees_paid_from_records);
    if (Number.isFinite(fromRecords)) {
      return Math.round(fromRecords);
    }
    const fees = Array.isArray(student?.fees) ? student.fees : [];
    return fees.reduce((sum, fee) => sum + getSafeAmount(fee?.amount), 0);
  };

  const setStudentFullStatus = (message, state = "") => {
    if (!studentFullStatus) {
      return;
    }
    studentFullStatus.textContent = message;
    studentFullStatus.classList.remove("success", "error");
    if (state) {
      studentFullStatus.classList.add(state);
    }
  };

  const setStudentFullSearchState = (isLoading) => {
    if (!studentFullSearchButton) {
      return;
    }
    studentFullSearchButton.disabled = isLoading;
    studentFullSearchButton.textContent = isLoading ? "Searching..." : "Search";
  };

  const matchesFullDetailsQuery = (student, query) => {
    if (!query) {
      return true;
    }

    const searchText = [
      student?.student_id,
      student?.full_name,
      student?.email,
      student?.phone,
      student?.course,
      student?.timings,
      student?.qualification,
      student?.address,
    ]
      .map((item) => normalizeText(item))
      .join(" ");

    return searchText.includes(query);
  };

  const renderStudentFullCards = (students) => {
    if (!studentFullResults) {
      return;
    }

    if (!students.length) {
      studentFullResults.innerHTML = '<div class="empty-state">No students found for current filters.</div>';
      return;
    }

    studentFullResults.innerHTML = students
      .map((student) => {
        const studentId = normalizeId(student.student_id);
        const fullName = String(student.full_name || "").trim();
        const totalFees = getSafeAmount(student.effective_total_fees ?? student.course_total_fees ?? student.total_fees);
        const feesPaid = getSafeAmount(student.fees_paid);
        const paidFromReceipts = getPaidFromReceipts(student);
        const balanceFees = Math.max(totalFees - Math.max(feesPaid, paidFromReceipts), 0);
        const joinedOn = formatDateForDisplay(student.joining_date || student.created_at);
        const fees = Array.isArray(student.fees) ? student.fees : [];
        const feeRows = fees.length
          ? fees
              .map(
                (fee) => `
                  <tr>
                    <td>${escapeHtml(fee.receipt_number || "-")}</td>
                    <td>${escapeHtml(formatTermForDisplay(fee.term))}</td>
                    <td>${escapeHtml(String(getSafeAmount(fee.amount)))}</td>
                    <td>${escapeHtml(formatDateForDisplay(fee.payment_date))}</td>
                  </tr>
                `,
              )
              .join("")
          : '<tr><td colspan="4">No fee records.</td></tr>';

        return `
          <article class="student-card">
            <div class="student-card-header">
              <h3>${escapeHtml(studentId)} - ${escapeHtml(fullName)}</h3>
            </div>
            <div class="student-card-actions">
              <button
                type="button"
                class="student-action-btn edit-btn"
                data-full-action="modify"
                data-student-id="${escapeHtml(studentId)}"
              >Modify</button>
              <button
                type="button"
                class="student-action-btn delete-btn"
                data-full-action="delete"
                data-student-id="${escapeHtml(studentId)}"
              >Delete</button>
            </div>
            <div class="student-meta">
              <div><strong>Email:</strong> ${escapeHtml(student.email || "-")}</div>
              <div><strong>Phone:</strong> ${escapeHtml(student.phone || "-")}</div>
              <div><strong>Course:</strong> ${escapeHtml(student.course || "-")}</div>
              <div><strong>Mode:</strong> ${escapeHtml(student.mode || "-")}</div>
              <div><strong>Joined:</strong> ${escapeHtml(joinedOn)}</div>
              <div><strong>Duration:</strong> ${escapeHtml(student.course_duration || "-")}</div>
              <div><strong>Qualification:</strong> ${escapeHtml(student.qualification || "-")}</div>
              <div><strong>Timings:</strong> ${escapeHtml(student.timings || "-")}</div>
              <div><strong>Address:</strong> ${escapeHtml(student.address || "-")}</div>
              <div><strong>Total Fees:</strong> ${escapeHtml(String(totalFees))}</div>
              <div><strong>Fees Paid:</strong> ${escapeHtml(String(feesPaid))}</div>
              <div><strong>Paid (Receipts):</strong> ${escapeHtml(String(paidFromReceipts))}</div>
              <div><strong>Balance Fees:</strong> ${escapeHtml(String(balanceFees))}</div>
              <div><strong>Term Fees:</strong> ${escapeHtml(formatTermForDisplay(student.term_fees))}</div>
            </div>
            <div class="fee-table-wrap">
              <table class="fee-table">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Term</th>
                    <th>Amount</th>
                    <th>Paid Date</th>
                  </tr>
                </thead>
                <tbody>${feeRows}</tbody>
              </table>
            </div>
          </article>
        `;
      })
      .join("");
  };

  const loadStudentFullDetails = async () => {
    const params = new URLSearchParams();
    const selectedCourse = (studentFullCourseInput?.value || "").trim();
    const selectedMonth = (studentFullMonthInput?.value || "").trim();
    const selectedYear = (studentFullYearInput?.value || "").trim();
    const selectedMode = normalizeText(studentFullModeInput?.value || "");
    const searchQuery = normalizeText(studentFullQueryInput?.value || "");

    if (selectedCourse) {
      params.set("course", selectedCourse);
    }
    if (selectedMonth) {
      params.set("join_month", selectedMonth);
    }
    if (selectedYear) {
      params.set("join_year", selectedYear);
    }

    setStudentFullSearchState(true);
    setStudentFullStatus("Loading full student details...");

    try {
      const query = params.toString();
      const response = await fetch(`/api/students${query ? `?${query}` : ""}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to load students.");
      }

      const allStudents = Array.isArray(data.students) ? data.students : [];
      const filteredStudents = allStudents.filter((student) => {
        const mode = normalizeText(student?.mode || "");
        if (selectedMode && mode !== selectedMode) {
          return false;
        }
        return matchesFullDetailsQuery(student, searchQuery);
      });

      renderStudentFullCards(filteredStudents);
      setStudentFullStatus(`Showing ${filteredStudents.length} student(s) in full details.`, "success");
    } catch (error) {
      renderStudentFullCards([]);
      setStudentFullStatus(error.message || "Failed to load full student details.", "error");
    } finally {
      setStudentFullSearchState(false);
    }
  };

  const openModifyPanelForStudent = (studentId) => {
    const modifyActionButton = document.querySelector("#student-action-modify");
    const modifyStudentIdInput = document.querySelector("#modify-student-id");
    const modifyLoadButton = document.querySelector("#modify-student-load");
    const normalizedStudentId = normalizeId(studentId);

    if (modifyStudentIdInput) {
      modifyStudentIdInput.value = normalizedStudentId;
    }
    modifyActionButton?.click();
    window.setTimeout(() => {
      modifyLoadButton?.click();
    }, 0);
  };

  const openDeletePanelForStudent = (studentId) => {
    const deleteActionButton = document.querySelector("#student-action-delete");
    const deleteStudentIdInput = document.querySelector("#delete-student-id");
    const normalizedStudentId = normalizeId(studentId);

    if (deleteStudentIdInput) {
      deleteStudentIdInput.value = normalizedStudentId;
    }
    deleteActionButton?.click();
  };

  studentFullResults?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const actionButton = target.closest("button[data-full-action][data-student-id]");
    if (!actionButton) {
      return;
    }

    const studentId = String(actionButton.dataset.studentId || "").trim();
    const action = String(actionButton.dataset.fullAction || "").trim();
    if (!studentId || !action) {
      return;
    }

    if (action === "modify") {
      openModifyPanelForStudent(studentId);
      return;
    }

    if (action === "delete") {
      openDeletePanelForStudent(studentId);
    }
  });

  studentFullDetailsFiltersForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadStudentFullDetails();
  });

  studentFullResetButton?.addEventListener("click", async () => {
    studentFullDetailsFiltersForm.reset();
    await loadStudentFullDetails();
  });

  document.addEventListener("student-full-details-opened", () => {
    loadStudentFullDetails();
  });
}

const trainerSection = document.querySelector("#find-student");
if (trainerSection) {
  const trainerQuickButtons = trainerSection.querySelectorAll(".trainer-quick-btn");
  const trainerQuickStatus = trainerSection.querySelector("#trainer-quick-status");
  const trainerActionPanels = trainerSection.querySelectorAll(".trainer-action-panel");
  const trainerActionAddButton = trainerSection.querySelector("#trainer-action-add");
  const trainerActionModifyButton = trainerSection.querySelector("#trainer-action-modify");
  const trainerActionDeleteButton = trainerSection.querySelector("#trainer-action-delete");
  const trainerActionShowButton = trainerSection.querySelector("#trainer-action-show");
  const trainerActionSalariesButton = trainerSection.querySelector("#trainer-action-salaries");

  const trainerAddForm = trainerSection.querySelector("#trainer-add-form");
  const trainerIdInput = trainerSection.querySelector("#trainer-id");
  const trainerNameInput = trainerSection.querySelector("#trainer-name");
  const trainerEmailInput = trainerSection.querySelector("#trainer-email");
  const trainerPhoneInput = trainerSection.querySelector("#trainer-phone");
  const trainerSpecializationGroup = trainerSection.querySelector("#trainer-specialization-group");
  const trainerModeInput = trainerSection.querySelector("#trainer-mode");
  const trainerAddressInput = trainerSection.querySelector("#trainer-address");
  const trainerAddStatus = trainerSection.querySelector("#trainer-add-status");
  const trainerSaveButton = trainerSection.querySelector("#trainer-save-btn");

  const trainerModifyForm = trainerSection.querySelector("#trainer-modify-form");
  const trainerModifyIdInput = trainerSection.querySelector("#trainer-modify-id");
  const trainerModifyLoadButton = trainerSection.querySelector("#trainer-modify-load-btn");
  const trainerModifyNameInput = trainerSection.querySelector("#trainer-modify-name");
  const trainerModifyEmailInput = trainerSection.querySelector("#trainer-modify-email");
  const trainerModifyPhoneInput = trainerSection.querySelector("#trainer-modify-phone");
  const trainerModifySpecializationGroup = trainerSection.querySelector("#trainer-modify-specialization-group");
  const trainerModifyModeInput = trainerSection.querySelector("#trainer-modify-mode");
  const trainerModifyAddressInput = trainerSection.querySelector("#trainer-modify-address");
  const trainerModifyStatus = trainerSection.querySelector("#trainer-modify-status");
  const trainerModifySaveButton = trainerSection.querySelector("#trainer-modify-save-btn");
  const trainerModifySearchIdInput = trainerSection.querySelector("#trainer-modify-search-id");
  const trainerModifySearchNameInput = trainerSection.querySelector("#trainer-modify-search-name");
  const trainerModifySearchSpecializationInput = trainerSection.querySelector("#trainer-modify-search-specialization");
  const trainerModifySearchModeInput = trainerSection.querySelector("#trainer-modify-search-mode");
  const trainerModifySearchMonthInput = trainerSection.querySelector("#trainer-modify-search-month");
  const trainerModifySearchYearInput = trainerSection.querySelector("#trainer-modify-search-year");
  const trainerModifySearchButton = trainerSection.querySelector("#trainer-modify-search-btn");
  const trainerModifySearchResetButton = trainerSection.querySelector("#trainer-modify-search-reset-btn");
  const trainerModifySearchResults = trainerSection.querySelector("#trainer-modify-search-results");
  const trainerModifySearchStatus = trainerSection.querySelector("#trainer-modify-search-status");

  const trainerDeleteForm = trainerSection.querySelector("#trainer-delete-form");
  const trainerDeleteIdInput = trainerSection.querySelector("#trainer-delete-id");
  const trainerDeleteStatus = trainerSection.querySelector("#trainer-delete-status");
  const trainerDeleteButton = trainerSection.querySelector("#trainer-delete-btn");
  const trainerDeleteSearchIdInput = trainerSection.querySelector("#trainer-delete-search-id");
  const trainerDeleteSearchNameInput = trainerSection.querySelector("#trainer-delete-search-name");
  const trainerDeleteSearchSpecializationInput = trainerSection.querySelector("#trainer-delete-search-specialization");
  const trainerDeleteSearchModeInput = trainerSection.querySelector("#trainer-delete-search-mode");
  const trainerDeleteSearchMonthInput = trainerSection.querySelector("#trainer-delete-search-month");
  const trainerDeleteSearchYearInput = trainerSection.querySelector("#trainer-delete-search-year");
  const trainerDeleteSearchButton = trainerSection.querySelector("#trainer-delete-search-btn");
  const trainerDeleteSearchResetButton = trainerSection.querySelector("#trainer-delete-search-reset-btn");
  const trainerDeleteSearchResults = trainerSection.querySelector("#trainer-delete-search-results");
  const trainerDeleteSearchStatus = trainerSection.querySelector("#trainer-delete-search-status");

  const trainerShowForm = trainerSection.querySelector("#trainer-show-form");
  const trainerFilterIdInput = trainerSection.querySelector("#trainer-filter-id");
  const trainerFilterNameInput = trainerSection.querySelector("#trainer-filter-name");
  const trainerFilterSpecializationInput = trainerSection.querySelector("#trainer-filter-specialization");
  const trainerFilterModeInput = trainerSection.querySelector("#trainer-filter-mode");
  const trainerFilterMonthInput = trainerSection.querySelector("#trainer-filter-month");
  const trainerFilterYearInput = trainerSection.querySelector("#trainer-filter-year");
  const trainerShowStatus = trainerSection.querySelector("#trainer-show-status");
  const trainerShowResults = trainerSection.querySelector("#trainer-show-results");
  const trainerShowSearchButton = trainerSection.querySelector("#trainer-show-search-btn");
  const trainerShowResetButton = trainerSection.querySelector("#trainer-show-reset-btn");

  const trainerSalaryAddForm = trainerSection.querySelector("#trainer-salary-add-form");
  const trainerSalarySearchIdInput = trainerSection.querySelector("#trainer-salary-search-id");
  const trainerSalarySearchNameInput = trainerSection.querySelector("#trainer-salary-search-name");
  const trainerSalarySearchSpecializationInput = trainerSection.querySelector("#trainer-salary-search-specialization");
  const trainerSalarySearchModeInput = trainerSection.querySelector("#trainer-salary-search-mode");
  const trainerSalarySearchMonthInput = trainerSection.querySelector("#trainer-salary-search-month");
  const trainerSalarySearchYearInput = trainerSection.querySelector("#trainer-salary-search-year");
  const trainerSalarySearchButton = trainerSection.querySelector("#trainer-salary-search-btn");
  const trainerSalarySearchResetButton = trainerSection.querySelector("#trainer-salary-search-reset-btn");
  const trainerSalarySearchResults = trainerSection.querySelector("#trainer-salary-search-results");
  const trainerSalarySearchStatus = trainerSection.querySelector("#trainer-salary-search-status");
  const trainerSalaryTrainerIdInput = trainerSection.querySelector("#trainer-salary-trainer-id");
  const trainerSalaryMonthInput = trainerSection.querySelector("#trainer-salary-month");
  const trainerSalaryAmountInput = trainerSection.querySelector("#trainer-salary-amount");
  const trainerSalaryDateInput = trainerSection.querySelector("#trainer-salary-date");
  const trainerSalaryVoucherInput = trainerSection.querySelector("#trainer-salary-voucher");
  const trainerSalaryAddStatus = trainerSection.querySelector("#trainer-salary-add-status");
  const trainerSalarySaveButton = trainerSection.querySelector("#trainer-salary-save-btn");

  const trainerSalaryModifyForm = trainerSection.querySelector("#trainer-salary-modify-form");
  const trainerSalaryModifyTrainerIdInput = trainerSection.querySelector("#trainer-salary-modify-trainer-id");
  const trainerSalaryModifyVoucherInput = trainerSection.querySelector("#trainer-salary-modify-voucher");
  const trainerSalaryLoadButton = trainerSection.querySelector("#trainer-salary-load-btn");
  const trainerSalaryModifyMonthInput = trainerSection.querySelector("#trainer-salary-modify-month");
  const trainerSalaryModifyAmountInput = trainerSection.querySelector("#trainer-salary-modify-amount");
  const trainerSalaryModifyDateInput = trainerSection.querySelector("#trainer-salary-modify-date");
  const trainerSalaryModifyStatus = trainerSection.querySelector("#trainer-salary-modify-status");
  const trainerSalaryModifySaveButton = trainerSection.querySelector("#trainer-salary-modify-save-btn");

  let loadedModifyTrainerId = "";
  let loadedSalaryVoucher = "";

  const normalizeKey = (value) => String(value || "").trim().toUpperCase();

  const setTrainerQuickStatus = (message, state = "") => {
    if (!trainerQuickStatus) {
      return;
    }

    trainerQuickStatus.textContent = message;
    trainerQuickStatus.classList.remove("info", "success", "error");
    if (state) {
      trainerQuickStatus.classList.add(state);
    }
  };

  const setTrainerFormStatus = (target, message, state = "") => {
    if (!target) {
      return;
    }

    target.textContent = message;
    target.classList.remove("success", "error");
    if (state) {
      target.classList.add(state);
    }
  };

  const setActiveTrainerQuickButton = (activeButton) => {
    trainerQuickButtons.forEach((button) => {
      button.classList.toggle("active", button === activeButton);
    });
  };

  const formatDateForDisplay = (value) => {
    if (!value) {
      return "-";
    }
    const parsed = new Date(`${String(value).split(" ")[0]}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }
    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const yyyy = parsed.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  };

  const formatMonthForDisplay = (value) => {
    const source = String(value || "");
    const match = source.match(/^(\d{4})-(\d{2})$/);
    if (!match) {
      return source || "-";
    }
    const [, year, month] = match;
    const monthNames = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    const monthIndex = Number(month) - 1;
    if (monthIndex < 0 || monthIndex > 11) {
      return source;
    }
    return `${monthNames[monthIndex]} ${year}`;
  };

  const getCurrentMonthValue = () => new Date().toISOString().slice(0, 7);

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const parseTrainerSpecializationList = (value) => {
    if (Array.isArray(value)) {
      const normalized = [];
      const seen = new Set();
      value.forEach((item) => {
        const courseName = String(item || "").trim();
        const key = normalizeCourseKey(courseName);
        if (!courseName || seen.has(key)) {
          return;
        }
        seen.add(key);
        normalized.push(courseName);
      });
      return normalized;
    }

    return String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter((item, index, list) => item && list.findIndex((entry) => normalizeCourseKey(entry) === normalizeCourseKey(item)) === index);
  };

  const getTrainerSelectedSpecializations = (groupElement) => {
    if (!(groupElement instanceof HTMLElement)) {
      return [];
    }
    return Array.from(groupElement.querySelectorAll('input[type="checkbox"][name="trainer-specialization"]:checked'))
      .map((checkbox) => String(checkbox.value || "").trim())
      .filter(Boolean);
  };

  const setTrainerSelectedSpecializations = (groupElement, values) => {
    if (!(groupElement instanceof HTMLElement)) {
      return;
    }
    const selectedKeys = new Set(parseTrainerSpecializationList(values).map((item) => normalizeCourseKey(item)));
    groupElement.querySelectorAll('input[type="checkbox"][name="trainer-specialization"]').forEach((checkbox) => {
      const isSelected = selectedKeys.has(normalizeCourseKey(checkbox.value));
      checkbox.checked = isSelected;
    });
  };

  const renderTrainerSpecializationCheckboxes = (groupElement, selectedValues = []) => {
    if (!(groupElement instanceof HTMLElement)) {
      return;
    }

    const selectedKeys = new Set(parseTrainerSpecializationList(selectedValues).map((item) => normalizeCourseKey(item)));
    const options = [];
    const seenCourses = new Set();
    cachedCoursePlans.forEach((coursePlan) => {
      const courseName = String(coursePlan?.course_name || "").trim();
      const key = normalizeCourseKey(courseName);
      if (!courseName || seenCourses.has(key)) {
        return;
      }
      seenCourses.add(key);
      options.push(`
        <label class="multi-checkbox-option">
          <input type="checkbox" name="trainer-specialization" value="${escapeHtml(courseName)}"${selectedKeys.has(key) ? " checked" : ""} />
          <span>${escapeHtml(courseName)}</span>
        </label>
      `);
    });

    if (!options.length) {
      groupElement.innerHTML = '<p class="multi-checkbox-help">No courses found. Add course plans in Others first.</p>';
      return;
    }

    groupElement.innerHTML = `<div class="multi-checkbox-options">${options.join("")}</div>`;
  };

  const syncTrainerSpecializationCheckboxes = () => {
    const addSelected = getTrainerSelectedSpecializations(trainerSpecializationGroup);
    const modifySelected = getTrainerSelectedSpecializations(trainerModifySpecializationGroup);
    renderTrainerSpecializationCheckboxes(trainerSpecializationGroup, addSelected);
    renderTrainerSpecializationCheckboxes(trainerModifySpecializationGroup, modifySelected);
  };

  const fetchNextTrainerIdValue = async () => {
    const response = await fetch("/api/trainers/next-id");
    if (!response.ok) {
      throw new Error("Unable to generate trainer ID.");
    }
    const data = await response.json();
    return data.trainer_id || "";
  };

  const fetchNextSalaryVoucherValue = async () => {
    const response = await fetch("/api/trainers/salaries/next-voucher");
    if (!response.ok) {
      throw new Error("Unable to generate salary voucher.");
    }
    const data = await response.json();
    return data.voucher_number || "";
  };

  const loadNextTrainerId = async () => {
    if (!trainerIdInput) {
      return;
    }
    try {
      trainerIdInput.value = await fetchNextTrainerIdValue();
    } catch (error) {
      console.error(error);
      trainerIdInput.value = "";
    }
  };

  const fetchTrainerById = async (trainerId) => {
    const normalizedTrainerId = normalizeKey(trainerId);
    if (!normalizedTrainerId) {
      throw new Error("Trainer ID is required.");
    }

    const response = await fetch(`/api/trainers?trainer_id=${encodeURIComponent(normalizedTrainerId)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to fetch trainer.");
    }

    const trainers = Array.isArray(data.trainers) ? data.trainers : [];
    const trainer = trainers.find((item) => normalizeKey(item.trainer_id) === normalizedTrainerId);
    if (!trainer) {
      throw new Error("Trainer not found.");
    }

    return trainer;
  };

  const fetchTrainersByFilters = async (filters = {}) => {
    const params = new URLSearchParams();
    const trainerId = String(filters.trainer_id || "").trim();
    const trainerName = String(filters.name || "").trim();
    const trainerSpecialization = String(filters.specialization || "").trim();
    const trainerMode = String(filters.mode || "").trim();
    const joinMonth = String(filters.join_month || "").trim();
    const joinYear = String(filters.join_year || "").trim();

    if (trainerId) {
      params.set("trainer_id", trainerId);
    }
    if (trainerName) {
      params.set("name", trainerName);
    }
    if (trainerSpecialization) {
      params.set("specialization", trainerSpecialization);
    }
    if (trainerMode) {
      params.set("mode", trainerMode);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    const query = params.toString();
    const response = await fetch(`/api/trainers${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to search trainers.");
    }

    return Array.isArray(data.trainers) ? data.trainers : [];
  };

  const bindTrainerSearch = (config) => {
    const {
      trainerIdFilterInput,
      trainerNameFilterInput,
      trainerSpecializationFilterInput,
      trainerModeFilterInput,
      trainerMonthFilterInput,
      trainerYearFilterInput,
      searchButton,
      resetButton,
      resultsSelect,
      statusTarget,
      targetTrainerIdInput,
      onTrainerSelected,
      defaultStatus = "Search by ID, name, specialization, mode, month, or year.",
      autoSelectSingleResult = false,
      clientSideSpecializationFilter = false,
    } = config || {};

    if (!searchButton || !resultsSelect || !targetTrainerIdInput) {
      return;
    }

    let matchedTrainers = [];

    const setSearchStatus = (message, state = "") => {
      setTrainerFormStatus(statusTarget, message, state);
    };

    const setSearchState = (isLoading) => {
      searchButton.disabled = isLoading;
      searchButton.textContent = isLoading ? "Searching..." : "Search";
    };

    const resetResults = () => {
      matchedTrainers = [];
      resultsSelect.innerHTML = '<option value="">Select trainer</option>';
    };

    const applySelectedTrainer = async () => {
      const selectedId = normalizeKey(resultsSelect.value);
      if (!selectedId) {
        return;
      }

      const selectedTrainer = matchedTrainers.find(
        (item) => normalizeKey(item.trainer_id) === selectedId,
      );
      if (!selectedTrainer) {
        setSearchStatus("Selected trainer was not found in current search results.", "error");
        return;
      }

      targetTrainerIdInput.value = normalizeKey(selectedTrainer.trainer_id);

      if (typeof onTrainerSelected === "function") {
        await onTrainerSelected(selectedTrainer);
      }

      setSearchStatus(`Selected ${normalizeKey(selectedTrainer.trainer_id)}.`, "success");
    };

    searchButton.addEventListener("click", async () => {
      setSearchState(true);
      setSearchStatus("Searching trainers...");

      try {
        const specializationFilterValue = String(trainerSpecializationFilterInput?.value || "").trim();
        matchedTrainers = await fetchTrainersByFilters({
          trainer_id: trainerIdFilterInput?.value || "",
          name: trainerNameFilterInput?.value || "",
          specialization: clientSideSpecializationFilter ? "" : specializationFilterValue,
          mode: trainerModeFilterInput?.value || "",
          join_month: trainerMonthFilterInput?.value || "",
          join_year: trainerYearFilterInput?.value || "",
        });

        if (clientSideSpecializationFilter && specializationFilterValue) {
          const normalizedSpecialization = normalizeCourseKey(specializationFilterValue);
          const specializationKey = normalizedSpecialization
            .replace(/&/g, "and")
            .replace(/[^a-z0-9]/g, "");
          matchedTrainers = matchedTrainers.filter((trainer) => {
            const specializations = parseTrainerSpecializationList(
              trainer?.specialization_list || trainer?.specialization || "",
            );
            return specializations.some(
              (item) => {
                const normalizedItem = normalizeCourseKey(item);
                if (normalizedItem === normalizedSpecialization) {
                  return true;
                }

                const itemKey = normalizedItem
                  .replace(/&/g, "and")
                  .replace(/[^a-z0-9]/g, "");
                return itemKey.includes(specializationKey) || specializationKey.includes(itemKey);
              },
            );
          });
        }

        resetResults();
        if (!matchedTrainers.length) {
          setSearchStatus("No trainers found for current filters.");
          return;
        }

        const options = matchedTrainers
          .map((trainer) => {
            const trainerId = normalizeKey(trainer.trainer_id);
            const joined = formatDateForDisplay(trainer.joining_date || trainer.created_at);
            const specializationList = parseTrainerSpecializationList(
              trainer?.specialization_list || trainer?.specialization || "",
            );
            const specializationText = specializationList.length ? specializationList.join(", ") : "-";
            const label = `${trainerId} - ${trainer.full_name || "-"} - ${specializationText} - ${trainer.mode || "-"} - Joined ${joined}`;
            return `<option value="${escapeHtml(trainerId)}">${escapeHtml(label)}</option>`;
          })
          .join("");
        resultsSelect.insertAdjacentHTML("beforeend", options);

        if (autoSelectSingleResult && matchedTrainers.length === 1) {
          resultsSelect.value = normalizeKey(matchedTrainers[0].trainer_id);
          await applySelectedTrainer();
          return;
        }

        setSearchStatus(`Found ${matchedTrainers.length} trainer(s). Select one.`, "success");
      } catch (error) {
        resetResults();
        setSearchStatus(error.message || "Failed to search trainers.", "error");
      } finally {
        setSearchState(false);
      }
    });

    resultsSelect.addEventListener("change", async () => {
      await applySelectedTrainer();
    });

    resetButton?.addEventListener("click", () => {
      trainerIdFilterInput && (trainerIdFilterInput.value = "");
      trainerNameFilterInput && (trainerNameFilterInput.value = "");
      trainerSpecializationFilterInput && (trainerSpecializationFilterInput.value = "");
      trainerModeFilterInput && (trainerModeFilterInput.value = "");
      trainerMonthFilterInput && (trainerMonthFilterInput.value = "");
      trainerYearFilterInput && (trainerYearFilterInput.value = "");
      targetTrainerIdInput.value = "";
      resetResults();
      setSearchStatus(defaultStatus);
    });

    resetResults();
    setSearchStatus(defaultStatus);
  };

  const applyTrainerToModifyForm = (trainer) => {
    loadedModifyTrainerId = normalizeKey(trainer?.trainer_id);
    if (trainerModifyIdInput) {
      trainerModifyIdInput.value = loadedModifyTrainerId;
    }
    if (trainerModifyNameInput) {
      trainerModifyNameInput.value = trainer?.full_name || "";
    }
    if (trainerModifyEmailInput) {
      trainerModifyEmailInput.value = trainer?.email || "";
    }
    if (trainerModifyPhoneInput) {
      trainerModifyPhoneInput.value = trainer?.phone || "";
    }
    setTrainerSelectedSpecializations(
      trainerModifySpecializationGroup,
      trainer?.specialization_list || trainer?.specialization || "",
    );
    if (trainerModifyModeInput) {
      trainerModifyModeInput.value = trainer?.mode || "";
    }
    if (trainerModifyAddressInput) {
      trainerModifyAddressInput.value = trainer?.address || "";
    }
    setTrainerFormStatus(trainerModifyStatus, `Loaded ${loadedModifyTrainerId}. You can update now.`, "success");
  };

  const setShowTrainerState = (isLoading) => {
    if (!trainerShowSearchButton) {
      return;
    }
    trainerShowSearchButton.disabled = isLoading;
    trainerShowSearchButton.textContent = isLoading ? "Searching..." : "Search";
  };

  const setShowTrainerStatus = (message, state = "") => {
    if (!trainerShowStatus) {
      return;
    }
    trainerShowStatus.textContent = message;
    trainerShowStatus.classList.remove("success", "error");
    if (state) {
      trainerShowStatus.classList.add(state);
    }
  };

  const renderTrainerResults = (trainers) => {
    if (!trainerShowResults) {
      return;
    }

    if (!trainers.length) {
      trainerShowResults.innerHTML = '<div class="empty-state">No trainers found for current filters.</div>';
      return;
    }

    trainerShowResults.innerHTML = trainers
      .map((trainer) => {
        const salaries = Array.isArray(trainer.salaries) ? trainer.salaries : [];
        const specializationList = parseTrainerSpecializationList(
          trainer?.specialization_list || trainer?.specialization || "",
        );
        const specializationText = specializationList.length
          ? specializationList.join(", ")
          : "-";
        const salaryRows = salaries.length
          ? salaries
              .map(
                (salary) => `
                  <tr>
                    <td>${escapeHtml(salary.voucher_number)}</td>
                    <td>${escapeHtml(formatMonthForDisplay(salary.salary_month))}</td>
                    <td>${escapeHtml(Number(salary.amount || 0).toFixed(2))}</td>
                    <td>${escapeHtml(formatDateForDisplay(salary.paid_date))}</td>
                  </tr>`,
              )
              .join("")
          : '<tr><td colspan="4">No salary records.</td></tr>';

        return `
          <article class="student-card">
            <div class="student-card-header">
              <h3>${escapeHtml(trainer.trainer_id)} - ${escapeHtml(trainer.full_name)}</h3>
            </div>
            <div class="student-meta">
              <div><strong>Email:</strong> ${escapeHtml(trainer.email)}</div>
              <div><strong>Phone:</strong> ${escapeHtml(trainer.phone)}</div>
              <div><strong>Specialization:</strong> ${escapeHtml(specializationText)}</div>
              <div><strong>Mode:</strong> ${escapeHtml(trainer.mode || "-")}</div>
              <div><strong>Joined:</strong> ${escapeHtml(formatDateForDisplay(trainer.joining_date || trainer.created_at))}</div>
              <div><strong>Address:</strong> ${escapeHtml(trainer.address)}</div>
              <div><strong>Total Salary Paid:</strong> ${escapeHtml(Number(trainer.total_salary || 0).toFixed(2))}</div>
            </div>
            <div class="fee-table-wrap">
              <table class="fee-table">
                <thead>
                  <tr>
                    <th>Voucher</th>
                    <th>Salary Month</th>
                    <th>Amount</th>
                    <th>Paid Date</th>
                  </tr>
                </thead>
                <tbody>${salaryRows}</tbody>
              </table>
            </div>
          </article>
        `;
      })
      .join("");
  };

  const loadTrainers = async () => {
    const params = new URLSearchParams();
    const trainerId = (trainerFilterIdInput?.value || "").trim();
    const trainerName = (trainerFilterNameInput?.value || "").trim();
    const specialization = (trainerFilterSpecializationInput?.value || "").trim();
    const mode = (trainerFilterModeInput?.value || "").trim();
    const joinMonth = (trainerFilterMonthInput?.value || "").trim();
    const joinYear = (trainerFilterYearInput?.value || "").trim();

    if (trainerId) {
      params.set("trainer_id", trainerId);
    }
    if (trainerName) {
      params.set("name", trainerName);
    }
    if (specialization) {
      params.set("specialization", specialization);
    }
    if (mode) {
      params.set("mode", mode);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    setShowTrainerState(true);
    setShowTrainerStatus("Loading trainers...");

    try {
      const query = params.toString();
      const response = await fetch(`/api/trainers${query ? `?${query}` : ""}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to load trainers.");
      }

      const trainers = Array.isArray(data.trainers) ? data.trainers : [];
      renderTrainerResults(trainers);
      setShowTrainerStatus(`Showing ${trainers.length} trainer(s).`, "success");
    } catch (error) {
      renderTrainerResults([]);
      setShowTrainerStatus(error.message || "Failed to load trainers.", "error");
    } finally {
      setShowTrainerState(false);
    }
  };

  const showTrainerActionPanel = async (panelKey, activeButton, statusText) => {
    const normalizedPanelKey = String(panelKey || "").trim();
    trainerActionPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.trainerPanel === normalizedPanelKey);
    });
    setActiveTrainerQuickButton(activeButton);
    setTrainerQuickStatus(statusText, "info");

    if (normalizedPanelKey === "add-trainer") {
      trainerNameInput?.focus();
      return;
    }

    if (normalizedPanelKey === "modify-trainer") {
      trainerModifyIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "delete-trainer") {
      trainerDeleteIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "show-trainers") {
      await loadTrainers();
      return;
    }

    if (normalizedPanelKey === "salaries") {
      trainerSalarySearchIdInput?.focus();
      if (trainerSalaryMonthInput && !trainerSalaryMonthInput.value) {
        trainerSalaryMonthInput.value = getCurrentMonthValue();
      }
      if (trainerSalaryDateInput && !trainerSalaryDateInput.value) {
        trainerSalaryDateInput.value = getTodayDateValue();
      }
      if (trainerSalaryVoucherInput && !trainerSalaryVoucherInput.value) {
        try {
          trainerSalaryVoucherInput.value = await fetchNextSalaryVoucherValue();
        } catch (error) {
          setTrainerFormStatus(
            trainerSalaryAddStatus,
            error.message || "Unable to generate salary voucher.",
            "error",
          );
        }
      }
      if (trainerSalaryTrainerIdInput && !trainerSalaryTrainerIdInput.value && lastSavedTrainerId) {
        trainerSalaryTrainerIdInput.value = normalizeKey(lastSavedTrainerId);
      }
      trainerSalarySearchButton?.click();
    }
  };

  loadNextTrainerId();
  syncTrainerSpecializationCheckboxes();
  document.addEventListener("course-plans-updated", () => {
    syncTrainerSpecializationCheckboxes();
  });
  setTrainerQuickStatus("Click an action button to open details.");
  bindTrainerSearch({
    trainerIdFilterInput: trainerModifySearchIdInput,
    trainerNameFilterInput: trainerModifySearchNameInput,
    trainerSpecializationFilterInput: trainerModifySearchSpecializationInput,
    trainerModeFilterInput: trainerModifySearchModeInput,
    trainerMonthFilterInput: trainerModifySearchMonthInput,
    trainerYearFilterInput: trainerModifySearchYearInput,
    searchButton: trainerModifySearchButton,
    resetButton: trainerModifySearchResetButton,
    resultsSelect: trainerModifySearchResults,
    statusTarget: trainerModifySearchStatus,
    targetTrainerIdInput: trainerModifyIdInput,
    onTrainerSelected: async (trainer) => {
      applyTrainerToModifyForm(trainer);
    },
  });
  bindTrainerSearch({
    trainerIdFilterInput: trainerDeleteSearchIdInput,
    trainerNameFilterInput: trainerDeleteSearchNameInput,
    trainerSpecializationFilterInput: trainerDeleteSearchSpecializationInput,
    trainerModeFilterInput: trainerDeleteSearchModeInput,
    trainerMonthFilterInput: trainerDeleteSearchMonthInput,
    trainerYearFilterInput: trainerDeleteSearchYearInput,
    searchButton: trainerDeleteSearchButton,
    resetButton: trainerDeleteSearchResetButton,
    resultsSelect: trainerDeleteSearchResults,
    statusTarget: trainerDeleteSearchStatus,
    targetTrainerIdInput: trainerDeleteIdInput,
  });
  bindTrainerSearch({
    trainerIdFilterInput: trainerSalarySearchIdInput,
    trainerNameFilterInput: trainerSalarySearchNameInput,
    trainerSpecializationFilterInput: trainerSalarySearchSpecializationInput,
    trainerModeFilterInput: trainerSalarySearchModeInput,
    trainerMonthFilterInput: trainerSalarySearchMonthInput,
    trainerYearFilterInput: trainerSalarySearchYearInput,
    searchButton: trainerSalarySearchButton,
    resetButton: trainerSalarySearchResetButton,
    resultsSelect: trainerSalarySearchResults,
    statusTarget: trainerSalarySearchStatus,
    targetTrainerIdInput: trainerSalaryTrainerIdInput,
    onTrainerSelected: async (trainer) => {
      const trainerId = normalizeKey(trainer?.trainer_id);
      if (trainerSalaryTrainerIdInput) {
        trainerSalaryTrainerIdInput.value = trainerId;
      }
      if (trainerSalaryModifyTrainerIdInput) {
        trainerSalaryModifyTrainerIdInput.value = trainerId;
      }
    },
    defaultStatus: "Search by ID, name, specialization, mode, month, or year.",
    autoSelectSingleResult: true,
    clientSideSpecializationFilter: true,
  });
  trainerSalarySearchResetButton?.addEventListener("click", () => {
    if (trainerSalaryModifyTrainerIdInput) {
      trainerSalaryModifyTrainerIdInput.value = "";
    }
  });

  trainerActionAddButton?.addEventListener("click", async () => {
    await showTrainerActionPanel("add-trainer", trainerActionAddButton, "Add trainer details form is open.");
  });

  trainerActionModifyButton?.addEventListener("click", async () => {
    await showTrainerActionPanel("modify-trainer", trainerActionModifyButton, "Modify trainer details form is open.");
  });

  trainerActionDeleteButton?.addEventListener("click", async () => {
    await showTrainerActionPanel("delete-trainer", trainerActionDeleteButton, "Delete trainer form is open.");
  });

  trainerActionShowButton?.addEventListener("click", async () => {
    await showTrainerActionPanel("show-trainers", trainerActionShowButton, "Trainer list is open.");
  });

  trainerActionSalariesButton?.addEventListener("click", async () => {
    await showTrainerActionPanel("salaries", trainerActionSalariesButton, "Trainer salaries panel is open.");
  });

  trainerAddForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const selectedSpecializations = getTrainerSelectedSpecializations(trainerSpecializationGroup);

    const payload = {
      trainer_id: trainerIdInput?.value || null,
      full_name: trainerNameInput?.value || "",
      email: trainerEmailInput?.value || "",
      phone: trainerPhoneInput?.value || "",
      specialization: selectedSpecializations,
      mode: trainerModeInput?.value || "",
      address: trainerAddressInput?.value || "",
    };

    if (trainerSaveButton) {
      trainerSaveButton.disabled = true;
      trainerSaveButton.textContent = "Saving...";
    }

    try {
      const response = await fetch("/api/trainers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save trainer.");
      }

      lastSavedTrainerId = normalizeKey(data.trainer_id);
      setTrainerFormStatus(trainerAddStatus, `Trainer ${data.trainer_id} saved successfully.`, "success");
      trainerAddForm.reset();
      setTrainerSelectedSpecializations(trainerSpecializationGroup, []);
      await loadNextTrainerId();
    } catch (error) {
      setTrainerFormStatus(trainerAddStatus, error.message || "Failed to save trainer.", "error");
    } finally {
      if (trainerSaveButton) {
        trainerSaveButton.disabled = false;
        trainerSaveButton.textContent = "Save Trainer";
      }
    }
  });

  trainerModifyLoadButton?.addEventListener("click", async () => {
    const trainerId = normalizeKey(trainerModifyIdInput?.value);
    if (!trainerId) {
      setTrainerFormStatus(trainerModifyStatus, "Please enter Trainer ID.", "error");
      return;
    }

    setTrainerFormStatus(trainerModifyStatus, "Loading trainer details...");
    try {
      const trainer = await fetchTrainerById(trainerId);
      applyTrainerToModifyForm(trainer);
    } catch (error) {
      loadedModifyTrainerId = "";
      setTrainerFormStatus(trainerModifyStatus, error.message || "Failed to load trainer.", "error");
    }
  });

  trainerModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const trainerId = normalizeKey(trainerModifyIdInput?.value);
    const selectedSpecializations = getTrainerSelectedSpecializations(trainerModifySpecializationGroup);
    if (!trainerId) {
      setTrainerFormStatus(trainerModifyStatus, "Trainer ID is required.", "error");
      return;
    }
    if (!loadedModifyTrainerId || loadedModifyTrainerId !== trainerId) {
      setTrainerFormStatus(trainerModifyStatus, "Load trainer details first, then update.", "error");
      return;
    }

    const payload = {
      full_name: trainerModifyNameInput?.value || "",
      email: trainerModifyEmailInput?.value || "",
      phone: trainerModifyPhoneInput?.value || "",
      specialization: selectedSpecializations,
      mode: trainerModifyModeInput?.value || "",
      address: trainerModifyAddressInput?.value || "",
    };

    if (trainerModifySaveButton) {
      trainerModifySaveButton.disabled = true;
      trainerModifySaveButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/trainers/${encodeURIComponent(trainerId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update trainer.");
      }

      setTrainerFormStatus(trainerModifyStatus, `Trainer ${trainerId} updated successfully.`, "success");
    } catch (error) {
      setTrainerFormStatus(trainerModifyStatus, error.message || "Failed to update trainer.", "error");
    } finally {
      if (trainerModifySaveButton) {
        trainerModifySaveButton.disabled = false;
        trainerModifySaveButton.textContent = "Update Trainer";
      }
    }
  });

  trainerDeleteForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const trainerId = normalizeKey(trainerDeleteIdInput?.value);
    if (!trainerId) {
      setTrainerFormStatus(trainerDeleteStatus, "Trainer ID is required.", "error");
      return;
    }

    const shouldDelete = window.confirm(
      `Delete ${trainerId}? This will also delete all salary records for this trainer.`,
    );
    if (!shouldDelete) {
      return;
    }

    if (trainerDeleteButton) {
      trainerDeleteButton.disabled = true;
      trainerDeleteButton.textContent = "Deleting...";
    }

    try {
      const response = await fetch(`/api/trainers/${encodeURIComponent(trainerId)}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to delete trainer.");
      }

      setTrainerFormStatus(trainerDeleteStatus, `Trainer ${trainerId} deleted successfully.`, "success");
      trainerDeleteForm.reset();
    } catch (error) {
      setTrainerFormStatus(trainerDeleteStatus, error.message || "Failed to delete trainer.", "error");
    } finally {
      if (trainerDeleteButton) {
        trainerDeleteButton.disabled = false;
        trainerDeleteButton.textContent = "Delete Trainer";
      }
    }
  });

  trainerShowForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadTrainers();
  });

  trainerShowResetButton?.addEventListener("click", async () => {
    trainerShowForm?.reset();
    await loadTrainers();
  });

  trainerSalaryAddForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      voucher_number: trainerSalaryVoucherInput?.value || null,
      trainer_id: trainerSalaryTrainerIdInput?.value || "",
      salary_month: trainerSalaryMonthInput?.value || "",
      amount: Number(trainerSalaryAmountInput?.value || 0),
      paid_date: trainerSalaryDateInput?.value || "",
    };

    if (trainerSalarySaveButton) {
      trainerSalarySaveButton.disabled = true;
      trainerSalarySaveButton.textContent = "Saving...";
    }

    try {
      if (!payload.voucher_number && trainerSalaryVoucherInput) {
        trainerSalaryVoucherInput.value = await fetchNextSalaryVoucherValue();
        payload.voucher_number = trainerSalaryVoucherInput.value;
      }

      const response = await fetch("/api/trainers/salaries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save salary.");
      }

      setTrainerFormStatus(
        trainerSalaryAddStatus,
        `Salary saved. Voucher ${data.voucher_number} for ${data.trainer_id}.`,
        "success",
      );

      const currentTrainerId = normalizeKey(trainerSalaryTrainerIdInput?.value);
      trainerSalaryAddForm.reset();
      if (trainerSalaryTrainerIdInput && currentTrainerId) {
        trainerSalaryTrainerIdInput.value = currentTrainerId;
      }
      if (trainerSalaryMonthInput) {
        trainerSalaryMonthInput.value = getCurrentMonthValue();
      }
      if (trainerSalaryDateInput) {
        trainerSalaryDateInput.value = getTodayDateValue();
      }
      if (trainerSalaryVoucherInput) {
        trainerSalaryVoucherInput.value = await fetchNextSalaryVoucherValue();
      }
    } catch (error) {
      setTrainerFormStatus(trainerSalaryAddStatus, error.message || "Failed to save salary.", "error");
    } finally {
      if (trainerSalarySaveButton) {
        trainerSalarySaveButton.disabled = false;
        trainerSalarySaveButton.textContent = "Save Salary";
      }
    }
  });

  trainerSalaryLoadButton?.addEventListener("click", async () => {
    const trainerId = normalizeKey(trainerSalaryModifyTrainerIdInput?.value);
    const voucherNumber = normalizeKey(trainerSalaryModifyVoucherInput?.value);
    if (!trainerId || !voucherNumber) {
      setTrainerFormStatus(
        trainerSalaryModifyStatus,
        "Trainer ID and Voucher Number are required.",
        "error",
      );
      return;
    }

    setTrainerFormStatus(trainerSalaryModifyStatus, "Loading salary details...");
    try {
      const trainer = await fetchTrainerById(trainerId);
      const salaries = Array.isArray(trainer.salaries) ? trainer.salaries : [];
      const salary = salaries.find((item) => normalizeKey(item.voucher_number) === voucherNumber);
      if (!salary) {
        throw new Error("Salary record not found for this trainer and voucher.");
      }

      loadedSalaryVoucher = voucherNumber;
      if (trainerSalaryModifyMonthInput) {
        trainerSalaryModifyMonthInput.value = salary.salary_month || "";
      }
      if (trainerSalaryModifyAmountInput) {
        trainerSalaryModifyAmountInput.value = Number(salary.amount || 0).toFixed(2);
      }
      if (trainerSalaryModifyDateInput) {
        trainerSalaryModifyDateInput.value = String(salary.paid_date || "").split(" ")[0];
      }
      setTrainerFormStatus(trainerSalaryModifyStatus, `Loaded ${voucherNumber}. You can update now.`, "success");
    } catch (error) {
      loadedSalaryVoucher = "";
      setTrainerFormStatus(trainerSalaryModifyStatus, error.message || "Failed to load salary.", "error");
    }
  });

  trainerSalaryModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const voucherNumber = normalizeKey(trainerSalaryModifyVoucherInput?.value);
    if (!voucherNumber) {
      setTrainerFormStatus(trainerSalaryModifyStatus, "Voucher Number is required.", "error");
      return;
    }
    if (!loadedSalaryVoucher || loadedSalaryVoucher !== voucherNumber) {
      setTrainerFormStatus(trainerSalaryModifyStatus, "Load salary details first, then update.", "error");
      return;
    }

    const payload = {
      salary_month: trainerSalaryModifyMonthInput?.value || "",
      amount: Number(trainerSalaryModifyAmountInput?.value || 0),
      paid_date: trainerSalaryModifyDateInput?.value || "",
    };

    if (trainerSalaryModifySaveButton) {
      trainerSalaryModifySaveButton.disabled = true;
      trainerSalaryModifySaveButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/trainers/salaries/${encodeURIComponent(voucherNumber)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update salary.");
      }

      setTrainerFormStatus(trainerSalaryModifyStatus, `Salary ${voucherNumber} updated successfully.`, "success");
    } catch (error) {
      setTrainerFormStatus(trainerSalaryModifyStatus, error.message || "Failed to update salary.", "error");
    } finally {
      if (trainerSalaryModifySaveButton) {
        trainerSalaryModifySaveButton.disabled = false;
        trainerSalaryModifySaveButton.textContent = "Update Salary";
      }
    }
  });
}

const nonTeachingSection = document.querySelector("#non-teaching");
if (nonTeachingSection) {
  const staffQuickButtons = nonTeachingSection.querySelectorAll(".staff-quick-btn");
  const staffQuickStatus = nonTeachingSection.querySelector("#staff-quick-status");
  const staffActionPanels = nonTeachingSection.querySelectorAll(".staff-action-panel");
  const staffActionAddButton = nonTeachingSection.querySelector("#staff-action-add");
  const staffActionModifyButton = nonTeachingSection.querySelector("#staff-action-modify");
  const staffActionDeleteButton = nonTeachingSection.querySelector("#staff-action-delete");
  const staffActionSalaryButton = nonTeachingSection.querySelector("#staff-action-salary");

  const staffAddForm = nonTeachingSection.querySelector("#staff-add-form");
  const staffIdInput = nonTeachingSection.querySelector("#staff-id");
  const staffNameInput = nonTeachingSection.querySelector("#staff-name");
  const staffEmailInput = nonTeachingSection.querySelector("#staff-email");
  const staffPhoneInput = nonTeachingSection.querySelector("#staff-phone");
  const staffDesignationInput = nonTeachingSection.querySelector("#staff-designation");
  const staffAddressInput = nonTeachingSection.querySelector("#staff-address");
  const staffAddStatus = nonTeachingSection.querySelector("#staff-add-status");
  const staffSaveButton = nonTeachingSection.querySelector("#staff-save-btn");

  const staffModifyForm = nonTeachingSection.querySelector("#staff-modify-form");
  const staffModifyIdInput = nonTeachingSection.querySelector("#staff-modify-id");
  const staffModifyLoadButton = nonTeachingSection.querySelector("#staff-modify-load-btn");
  const staffModifyNameInput = nonTeachingSection.querySelector("#staff-modify-name");
  const staffModifyEmailInput = nonTeachingSection.querySelector("#staff-modify-email");
  const staffModifyPhoneInput = nonTeachingSection.querySelector("#staff-modify-phone");
  const staffModifyDesignationInput = nonTeachingSection.querySelector("#staff-modify-designation");
  const staffModifyAddressInput = nonTeachingSection.querySelector("#staff-modify-address");
  const staffModifyStatus = nonTeachingSection.querySelector("#staff-modify-status");
  const staffModifySaveButton = nonTeachingSection.querySelector("#staff-modify-save-btn");
  const staffModifySearchIdInput = nonTeachingSection.querySelector("#staff-modify-search-id");
  const staffModifySearchNameInput = nonTeachingSection.querySelector("#staff-modify-search-name");
  const staffModifySearchDesignationInput = nonTeachingSection.querySelector("#staff-modify-search-designation");
  const staffModifySearchMonthInput = nonTeachingSection.querySelector("#staff-modify-search-month");
  const staffModifySearchYearInput = nonTeachingSection.querySelector("#staff-modify-search-year");
  const staffModifySearchButton = nonTeachingSection.querySelector("#staff-modify-search-btn");
  const staffModifySearchResetButton = nonTeachingSection.querySelector("#staff-modify-search-reset-btn");
  const staffModifySearchResults = nonTeachingSection.querySelector("#staff-modify-search-results");
  const staffModifySearchStatus = nonTeachingSection.querySelector("#staff-modify-search-status");

  const staffDeleteForm = nonTeachingSection.querySelector("#staff-delete-form");
  const staffDeleteIdInput = nonTeachingSection.querySelector("#staff-delete-id");
  const staffDeleteStatus = nonTeachingSection.querySelector("#staff-delete-status");
  const staffDeleteButton = nonTeachingSection.querySelector("#staff-delete-btn");
  const staffDeleteSearchIdInput = nonTeachingSection.querySelector("#staff-delete-search-id");
  const staffDeleteSearchNameInput = nonTeachingSection.querySelector("#staff-delete-search-name");
  const staffDeleteSearchDesignationInput = nonTeachingSection.querySelector("#staff-delete-search-designation");
  const staffDeleteSearchMonthInput = nonTeachingSection.querySelector("#staff-delete-search-month");
  const staffDeleteSearchYearInput = nonTeachingSection.querySelector("#staff-delete-search-year");
  const staffDeleteSearchButton = nonTeachingSection.querySelector("#staff-delete-search-btn");
  const staffDeleteSearchResetButton = nonTeachingSection.querySelector("#staff-delete-search-reset-btn");
  const staffDeleteSearchResults = nonTeachingSection.querySelector("#staff-delete-search-results");
  const staffDeleteSearchStatus = nonTeachingSection.querySelector("#staff-delete-search-status");

  const staffSalaryAddForm = nonTeachingSection.querySelector("#staff-salary-add-form");
  const staffSalaryStaffIdInput = nonTeachingSection.querySelector("#staff-salary-staff-id");
  const staffSalaryMonthInput = nonTeachingSection.querySelector("#staff-salary-month");
  const staffSalaryAmountInput = nonTeachingSection.querySelector("#staff-salary-amount");
  const staffSalaryDateInput = nonTeachingSection.querySelector("#staff-salary-date");
  const staffSalaryVoucherInput = nonTeachingSection.querySelector("#staff-salary-voucher");
  const staffSalaryAddStatus = nonTeachingSection.querySelector("#staff-salary-add-status");
  const staffSalarySaveButton = nonTeachingSection.querySelector("#staff-salary-save-btn");

  const staffSalaryModifyForm = nonTeachingSection.querySelector("#staff-salary-modify-form");
  const staffSalaryModifyStaffIdInput = nonTeachingSection.querySelector("#staff-salary-modify-staff-id");
  const staffSalaryModifyVoucherInput = nonTeachingSection.querySelector("#staff-salary-modify-voucher");
  const staffSalaryLoadButton = nonTeachingSection.querySelector("#staff-salary-load-btn");
  const staffSalaryModifyMonthInput = nonTeachingSection.querySelector("#staff-salary-modify-month");
  const staffSalaryModifyAmountInput = nonTeachingSection.querySelector("#staff-salary-modify-amount");
  const staffSalaryModifyDateInput = nonTeachingSection.querySelector("#staff-salary-modify-date");
  const staffSalaryModifyStatus = nonTeachingSection.querySelector("#staff-salary-modify-status");
  const staffSalaryModifySaveButton = nonTeachingSection.querySelector("#staff-salary-modify-save-btn");

  let loadedModifyStaffId = "";
  let loadedStaffSalaryVoucher = "";

  const normalizeKey = (value) => String(value || "").trim().toUpperCase();

  const setStaffQuickStatus = (message, state = "") => {
    if (!staffQuickStatus) {
      return;
    }

    staffQuickStatus.textContent = message;
    staffQuickStatus.classList.remove("info", "success", "error");
    if (state) {
      staffQuickStatus.classList.add(state);
    }
  };

  const setStaffFormStatus = (target, message, state = "") => {
    if (!target) {
      return;
    }

    target.textContent = message;
    target.classList.remove("success", "error");
    if (state) {
      target.classList.add(state);
    }
  };

  const setActiveStaffQuickButton = (activeButton) => {
    staffQuickButtons.forEach((button) => {
      button.classList.toggle("active", button === activeButton);
    });
  };

  const getCurrentMonthValue = () => new Date().toISOString().slice(0, 7);

  const fetchNextStaffIdValue = async () => {
    const response = await fetch("/api/staff/next-id");
    if (!response.ok) {
      throw new Error("Unable to generate staff ID.");
    }
    const data = await response.json();
    return data.staff_id || "";
  };

  const fetchNextStaffSalaryVoucherValue = async () => {
    const response = await fetch("/api/staff/salaries/next-voucher");
    if (!response.ok) {
      throw new Error("Unable to generate salary voucher.");
    }
    const data = await response.json();
    return data.voucher_number || "";
  };

  const loadNextStaffId = async () => {
    if (!staffIdInput) {
      return;
    }
    try {
      staffIdInput.value = await fetchNextStaffIdValue();
    } catch (error) {
      console.error(error);
      staffIdInput.value = "";
    }
  };

  const fetchStaffById = async (staffId) => {
    const normalizedStaffId = normalizeKey(staffId);
    if (!normalizedStaffId) {
      throw new Error("Staff ID is required.");
    }

    const response = await fetch(`/api/staff?staff_id=${encodeURIComponent(normalizedStaffId)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to fetch staff.");
    }

    const staffList = Array.isArray(data.staff) ? data.staff : [];
    const staff = staffList.find((item) => normalizeKey(item.staff_id) === normalizedStaffId);
    if (!staff) {
      throw new Error("Staff not found.");
    }

    return staff;
  };

  const formatStaffJoinDateForSearch = (value) => {
    const rawDate = String(value || "").split(" ")[0];
    if (!rawDate) {
      return "-";
    }

    const parsed = new Date(`${rawDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return rawDate;
    }

    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const yyyy = String(parsed.getFullYear());
    return `${dd}-${mm}-${yyyy}`;
  };

  const fetchStaffByFilters = async (filters = {}) => {
    const params = new URLSearchParams();
    const staffId = String(filters.staff_id || "").trim();
    const staffName = String(filters.name || "").trim();
    const staffDesignation = String(filters.designation || "").trim();
    const joinMonth = String(filters.join_month || "").trim();
    const joinYear = String(filters.join_year || "").trim();

    if (staffId) {
      params.set("staff_id", staffId);
    }
    if (staffName) {
      params.set("name", staffName);
    }
    if (staffDesignation) {
      params.set("designation", staffDesignation);
    }
    if (joinMonth) {
      params.set("join_month", joinMonth);
    }
    if (joinYear) {
      params.set("join_year", joinYear);
    }

    const query = params.toString();
    const response = await fetch(`/api/staff${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to search staff.");
    }

    return Array.isArray(data.staff) ? data.staff : [];
  };

  const bindStaffSearch = (config) => {
    const {
      staffIdFilterInput,
      staffNameFilterInput,
      staffDesignationFilterInput,
      staffMonthFilterInput,
      staffYearFilterInput,
      searchButton,
      resetButton,
      resultsSelect,
      statusTarget,
      targetStaffIdInput,
      onStaffSelected,
      defaultStatus = "Search by ID, name, designation, month, or year.",
    } = config || {};

    if (!searchButton || !resultsSelect || !targetStaffIdInput) {
      return;
    }

    let matchedStaff = [];

    const setSearchStatus = (message, state = "") => {
      setStaffFormStatus(statusTarget, message, state);
    };

    const setSearchState = (isLoading) => {
      searchButton.disabled = isLoading;
      searchButton.textContent = isLoading ? "Searching..." : "Search";
    };

    const resetResults = () => {
      matchedStaff = [];
      resultsSelect.innerHTML = '<option value="">Select staff</option>';
    };

    const applySelectedStaff = async () => {
      const selectedId = normalizeKey(resultsSelect.value);
      if (!selectedId) {
        return;
      }

      const selectedStaff = matchedStaff.find(
        (item) => normalizeKey(item.staff_id) === selectedId,
      );
      if (!selectedStaff) {
        setSearchStatus("Selected staff was not found in current search results.", "error");
        return;
      }

      targetStaffIdInput.value = normalizeKey(selectedStaff.staff_id);

      if (typeof onStaffSelected === "function") {
        await onStaffSelected(selectedStaff);
      }

      setSearchStatus(`Selected ${normalizeKey(selectedStaff.staff_id)}.`, "success");
    };

    searchButton.addEventListener("click", async () => {
      setSearchState(true);
      setSearchStatus("Searching staff...");

      try {
        matchedStaff = await fetchStaffByFilters({
          staff_id: staffIdFilterInput?.value || "",
          name: staffNameFilterInput?.value || "",
          designation: staffDesignationFilterInput?.value || "",
          join_month: staffMonthFilterInput?.value || "",
          join_year: staffYearFilterInput?.value || "",
        });

        resetResults();
        if (!matchedStaff.length) {
          setSearchStatus("No staff found for current filters.");
          return;
        }

        matchedStaff.forEach((staff) => {
          const staffId = normalizeKey(staff.staff_id);
          const joined = formatStaffJoinDateForSearch(staff.joining_date || staff.created_at);
          const label = `${staffId} - ${staff.full_name || "-"} - ${staff.designation || "-"} - Joined ${joined}`;
          const option = document.createElement("option");
          option.value = staffId;
          option.textContent = label;
          resultsSelect.appendChild(option);
        });

        setSearchStatus(`Found ${matchedStaff.length} staff record(s). Select one.`, "success");
      } catch (error) {
        resetResults();
        setSearchStatus(error.message || "Failed to search staff.", "error");
      } finally {
        setSearchState(false);
      }
    });

    resultsSelect.addEventListener("change", async () => {
      await applySelectedStaff();
    });

    resetButton?.addEventListener("click", () => {
      staffIdFilterInput && (staffIdFilterInput.value = "");
      staffNameFilterInput && (staffNameFilterInput.value = "");
      staffDesignationFilterInput && (staffDesignationFilterInput.value = "");
      staffMonthFilterInput && (staffMonthFilterInput.value = "");
      staffYearFilterInput && (staffYearFilterInput.value = "");
      targetStaffIdInput.value = "";
      resetResults();
      setSearchStatus(defaultStatus);
    });

    resetResults();
    setSearchStatus(defaultStatus);
  };

  const applyStaffToModifyForm = (staff) => {
    loadedModifyStaffId = normalizeKey(staff?.staff_id);
    if (staffModifyIdInput) {
      staffModifyIdInput.value = loadedModifyStaffId;
    }
    if (staffModifyNameInput) {
      staffModifyNameInput.value = staff?.full_name || "";
    }
    if (staffModifyEmailInput) {
      staffModifyEmailInput.value = staff?.email || "";
    }
    if (staffModifyPhoneInput) {
      staffModifyPhoneInput.value = staff?.phone || "";
    }
    if (staffModifyDesignationInput) {
      staffModifyDesignationInput.value = staff?.designation || "";
    }
    if (staffModifyAddressInput) {
      staffModifyAddressInput.value = staff?.address || "";
    }
    setStaffFormStatus(staffModifyStatus, `Loaded ${loadedModifyStaffId}. You can update now.`, "success");
  };

  const showStaffActionPanel = async (panelKey, activeButton, statusText) => {
    const normalizedPanelKey = String(panelKey || "").trim();
    staffActionPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.staffPanel === normalizedPanelKey);
    });
    setActiveStaffQuickButton(activeButton);
    setStaffQuickStatus(statusText, "info");

    if (normalizedPanelKey === "add-staff") {
      staffNameInput?.focus();
      return;
    }

    if (normalizedPanelKey === "modify-staff") {
      staffModifyIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "delete-staff") {
      staffDeleteIdInput?.focus();
      return;
    }

    if (normalizedPanelKey === "salary") {
      if (staffSalaryMonthInput && !staffSalaryMonthInput.value) {
        staffSalaryMonthInput.value = getCurrentMonthValue();
      }
      if (staffSalaryDateInput && !staffSalaryDateInput.value) {
        staffSalaryDateInput.value = getTodayDateValue();
      }
      if (staffSalaryVoucherInput && !staffSalaryVoucherInput.value) {
        try {
          staffSalaryVoucherInput.value = await fetchNextStaffSalaryVoucherValue();
        } catch (error) {
          setStaffFormStatus(staffSalaryAddStatus, error.message || "Unable to generate voucher.", "error");
        }
      }
      if (staffSalaryStaffIdInput && !staffSalaryStaffIdInput.value && lastSavedStaffId) {
        staffSalaryStaffIdInput.value = normalizeKey(lastSavedStaffId);
      }
    }
  };

  loadNextStaffId();
  setStaffQuickStatus("Click an action button to open details.");
  bindStaffSearch({
    staffIdFilterInput: staffModifySearchIdInput,
    staffNameFilterInput: staffModifySearchNameInput,
    staffDesignationFilterInput: staffModifySearchDesignationInput,
    staffMonthFilterInput: staffModifySearchMonthInput,
    staffYearFilterInput: staffModifySearchYearInput,
    searchButton: staffModifySearchButton,
    resetButton: staffModifySearchResetButton,
    resultsSelect: staffModifySearchResults,
    statusTarget: staffModifySearchStatus,
    targetStaffIdInput: staffModifyIdInput,
    onStaffSelected: async (staff) => {
      applyStaffToModifyForm(staff);
    },
  });
  bindStaffSearch({
    staffIdFilterInput: staffDeleteSearchIdInput,
    staffNameFilterInput: staffDeleteSearchNameInput,
    staffDesignationFilterInput: staffDeleteSearchDesignationInput,
    staffMonthFilterInput: staffDeleteSearchMonthInput,
    staffYearFilterInput: staffDeleteSearchYearInput,
    searchButton: staffDeleteSearchButton,
    resetButton: staffDeleteSearchResetButton,
    resultsSelect: staffDeleteSearchResults,
    statusTarget: staffDeleteSearchStatus,
    targetStaffIdInput: staffDeleteIdInput,
  });

  staffActionAddButton?.addEventListener("click", async () => {
    await showStaffActionPanel("add-staff", staffActionAddButton, "Add staff details form is open.");
  });

  staffActionModifyButton?.addEventListener("click", async () => {
    await showStaffActionPanel("modify-staff", staffActionModifyButton, "Modify staff details form is open.");
  });

  staffActionDeleteButton?.addEventListener("click", async () => {
    await showStaffActionPanel("delete-staff", staffActionDeleteButton, "Delete staff form is open.");
  });

  staffActionSalaryButton?.addEventListener("click", async () => {
    await showStaffActionPanel("salary", staffActionSalaryButton, "Staff salary panel is open.");
  });

  staffAddForm?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const payload = {
      staff_id: staffIdInput?.value || null,
      full_name: staffNameInput?.value || "",
      email: staffEmailInput?.value || "",
      phone: staffPhoneInput?.value || "",
      designation: staffDesignationInput?.value || "",
      address: staffAddressInput?.value || "",
    };

    if (staffSaveButton) {
      staffSaveButton.disabled = true;
      staffSaveButton.textContent = "Saving...";
    }

    try {
      const response = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save staff.");
      }

      lastSavedStaffId = normalizeKey(data.staff_id);
      setStaffFormStatus(staffAddStatus, `Staff ${data.staff_id} saved successfully.`, "success");
      staffAddForm.reset();
      await loadNextStaffId();
    } catch (error) {
      setStaffFormStatus(staffAddStatus, error.message || "Failed to save staff.", "error");
    } finally {
      if (staffSaveButton) {
        staffSaveButton.disabled = false;
        staffSaveButton.textContent = "Save Staff";
      }
    }
  });

  staffModifyLoadButton?.addEventListener("click", async () => {
    const staffId = normalizeKey(staffModifyIdInput?.value);
    if (!staffId) {
      setStaffFormStatus(staffModifyStatus, "Please enter Staff ID.", "error");
      return;
    }

    setStaffFormStatus(staffModifyStatus, "Loading staff details...");
    try {
      const staff = await fetchStaffById(staffId);
      applyStaffToModifyForm(staff);
    } catch (error) {
      loadedModifyStaffId = "";
      setStaffFormStatus(staffModifyStatus, error.message || "Failed to load staff.", "error");
    }
  });

  staffModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const staffId = normalizeKey(staffModifyIdInput?.value);
    if (!staffId) {
      setStaffFormStatus(staffModifyStatus, "Staff ID is required.", "error");
      return;
    }
    if (!loadedModifyStaffId || loadedModifyStaffId !== staffId) {
      setStaffFormStatus(staffModifyStatus, "Load staff details first, then update.", "error");
      return;
    }

    const payload = {
      full_name: staffModifyNameInput?.value || "",
      email: staffModifyEmailInput?.value || "",
      phone: staffModifyPhoneInput?.value || "",
      designation: staffModifyDesignationInput?.value || "",
      address: staffModifyAddressInput?.value || "",
    };

    if (staffModifySaveButton) {
      staffModifySaveButton.disabled = true;
      staffModifySaveButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/staff/${encodeURIComponent(staffId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update staff.");
      }

      setStaffFormStatus(staffModifyStatus, `Staff ${staffId} updated successfully.`, "success");
    } catch (error) {
      setStaffFormStatus(staffModifyStatus, error.message || "Failed to update staff.", "error");
    } finally {
      if (staffModifySaveButton) {
        staffModifySaveButton.disabled = false;
        staffModifySaveButton.textContent = "Update Staff";
      }
    }
  });

  staffDeleteForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const staffId = normalizeKey(staffDeleteIdInput?.value);
    if (!staffId) {
      setStaffFormStatus(staffDeleteStatus, "Staff ID is required.", "error");
      return;
    }

    const shouldDelete = window.confirm(
      `Delete ${staffId}? This will also delete all salary records for this staff.`,
    );
    if (!shouldDelete) {
      return;
    }

    if (staffDeleteButton) {
      staffDeleteButton.disabled = true;
      staffDeleteButton.textContent = "Deleting...";
    }

    try {
      const response = await fetch(`/api/staff/${encodeURIComponent(staffId)}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to delete staff.");
      }

      setStaffFormStatus(staffDeleteStatus, `Staff ${staffId} deleted successfully.`, "success");
      staffDeleteForm.reset();
    } catch (error) {
      setStaffFormStatus(staffDeleteStatus, error.message || "Failed to delete staff.", "error");
    } finally {
      if (staffDeleteButton) {
        staffDeleteButton.disabled = false;
        staffDeleteButton.textContent = "Delete Staff";
      }
    }
  });

  staffSalaryAddForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      voucher_number: staffSalaryVoucherInput?.value || null,
      staff_id: staffSalaryStaffIdInput?.value || "",
      salary_month: staffSalaryMonthInput?.value || "",
      amount: Number(staffSalaryAmountInput?.value || 0),
      paid_date: staffSalaryDateInput?.value || "",
    };

    if (staffSalarySaveButton) {
      staffSalarySaveButton.disabled = true;
      staffSalarySaveButton.textContent = "Saving...";
    }

    try {
      if (!payload.voucher_number && staffSalaryVoucherInput) {
        staffSalaryVoucherInput.value = await fetchNextStaffSalaryVoucherValue();
        payload.voucher_number = staffSalaryVoucherInput.value;
      }

      const response = await fetch("/api/staff/salaries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save salary.");
      }

      setStaffFormStatus(
        staffSalaryAddStatus,
        `Salary saved. Voucher ${data.voucher_number} for ${data.staff_id}.`,
        "success",
      );

      const currentStaffId = normalizeKey(staffSalaryStaffIdInput?.value);
      staffSalaryAddForm.reset();
      if (staffSalaryStaffIdInput && currentStaffId) {
        staffSalaryStaffIdInput.value = currentStaffId;
      }
      if (staffSalaryMonthInput) {
        staffSalaryMonthInput.value = getCurrentMonthValue();
      }
      if (staffSalaryDateInput) {
        staffSalaryDateInput.value = getTodayDateValue();
      }
      if (staffSalaryVoucherInput) {
        staffSalaryVoucherInput.value = await fetchNextStaffSalaryVoucherValue();
      }
    } catch (error) {
      setStaffFormStatus(staffSalaryAddStatus, error.message || "Failed to save salary.", "error");
    } finally {
      if (staffSalarySaveButton) {
        staffSalarySaveButton.disabled = false;
        staffSalarySaveButton.textContent = "Save Salary";
      }
    }
  });

  staffSalaryLoadButton?.addEventListener("click", async () => {
    const staffId = normalizeKey(staffSalaryModifyStaffIdInput?.value);
    const voucherNumber = normalizeKey(staffSalaryModifyVoucherInput?.value);
    if (!staffId || !voucherNumber) {
      setStaffFormStatus(staffSalaryModifyStatus, "Staff ID and Voucher Number are required.", "error");
      return;
    }

    setStaffFormStatus(staffSalaryModifyStatus, "Loading salary details...");
    try {
      const staff = await fetchStaffById(staffId);
      const salaries = Array.isArray(staff.salaries) ? staff.salaries : [];
      const salary = salaries.find((item) => normalizeKey(item.voucher_number) === voucherNumber);
      if (!salary) {
        throw new Error("Salary record not found for this staff and voucher.");
      }

      loadedStaffSalaryVoucher = voucherNumber;
      if (staffSalaryModifyMonthInput) {
        staffSalaryModifyMonthInput.value = salary.salary_month || "";
      }
      if (staffSalaryModifyAmountInput) {
        staffSalaryModifyAmountInput.value = Number(salary.amount || 0).toFixed(2);
      }
      if (staffSalaryModifyDateInput) {
        staffSalaryModifyDateInput.value = String(salary.paid_date || "").split(" ")[0];
      }
      setStaffFormStatus(staffSalaryModifyStatus, `Loaded ${voucherNumber}. You can update now.`, "success");
    } catch (error) {
      loadedStaffSalaryVoucher = "";
      setStaffFormStatus(staffSalaryModifyStatus, error.message || "Failed to load salary.", "error");
    }
  });

  staffSalaryModifyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const voucherNumber = normalizeKey(staffSalaryModifyVoucherInput?.value);
    if (!voucherNumber) {
      setStaffFormStatus(staffSalaryModifyStatus, "Voucher Number is required.", "error");
      return;
    }
    if (!loadedStaffSalaryVoucher || loadedStaffSalaryVoucher !== voucherNumber) {
      setStaffFormStatus(staffSalaryModifyStatus, "Load salary details first, then update.", "error");
      return;
    }

    const payload = {
      salary_month: staffSalaryModifyMonthInput?.value || "",
      amount: Number(staffSalaryModifyAmountInput?.value || 0),
      paid_date: staffSalaryModifyDateInput?.value || "",
    };

    if (staffSalaryModifySaveButton) {
      staffSalaryModifySaveButton.disabled = true;
      staffSalaryModifySaveButton.textContent = "Updating...";
    }

    try {
      const response = await fetch(`/api/staff/salaries/${encodeURIComponent(voucherNumber)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to update salary.");
      }

      setStaffFormStatus(staffSalaryModifyStatus, `Salary ${voucherNumber} updated successfully.`, "success");
    } catch (error) {
      setStaffFormStatus(staffSalaryModifyStatus, error.message || "Failed to update salary.", "error");
    } finally {
      if (staffSalaryModifySaveButton) {
        staffSalaryModifySaveButton.disabled = false;
        staffSalaryModifySaveButton.textContent = "Update Salary";
      }
    }
  });
}

const certificateSection = document.querySelector("#certificate");
if (certificateSection) {
  const certificateFilterForm = certificateSection.querySelector("#certificate-filter-form");
  const certificateFilterIdInput = certificateSection.querySelector("#certificate-filter-id");
  const certificateFilterNameInput = certificateSection.querySelector("#certificate-filter-name");
  const certificateFilterCourseInput = certificateSection.querySelector("#certificate-filter-course");
  const certificateSearchButton = certificateSection.querySelector("#certificate-search-btn");
  const certificateResetButton = certificateSection.querySelector("#certificate-reset-btn");
  const certificateStatus = certificateSection.querySelector("#certificate-status");
  const certificateResults = certificateSection.querySelector("#certificate-results");

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const toDateDisplay = (value) => {
    const source = String(value || "").trim();
    if (!source) {
      return "-";
    }
    const parsed = new Date(`${source.split(" ")[0]}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return source;
    }
    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = parsed.getFullYear();
    return `${day}-${month}-${year}`;
  };

  const toDateTimeDisplay = (value) => {
    const source = String(value || "").trim();
    if (!source) {
      return "-";
    }
    const parsed = new Date(source.replace(" ", "T"));
    if (Number.isNaN(parsed.getTime())) {
      return source;
    }
    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = parsed.getFullYear();
    const hours = String(parsed.getHours()).padStart(2, "0");
    const minutes = String(parsed.getMinutes()).padStart(2, "0");
    return `${day}-${month}-${year} ${hours}:${minutes}`;
  };

  const setCertificateStatus = (message, state = "") => {
    if (!certificateStatus) {
      return;
    }
    certificateStatus.textContent = message;
    certificateStatus.classList.remove("success", "error");
    if (state) {
      certificateStatus.classList.add(state);
    }
  };

  const setCertificateSearchState = (isLoading) => {
    if (!certificateSearchButton) {
      return;
    }
    certificateSearchButton.disabled = isLoading;
    certificateSearchButton.textContent = isLoading ? "Loading..." : "Search";
  };

  const fetchEligibleStudents = async () => {
    const params = new URLSearchParams();
    const studentId = String(certificateFilterIdInput?.value || "").trim();
    const studentName = String(certificateFilterNameInput?.value || "").trim();
    const studentCourse = String(certificateFilterCourseInput?.value || "").trim();

    if (studentId) {
      params.set("student_id", studentId);
    }
    if (studentName) {
      params.set("name", studentName);
    }
    if (studentCourse) {
      params.set("course", studentCourse);
    }

    const query = params.toString();
    const response = await fetch(`/api/certificates/eligible${query ? `?${query}` : ""}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "Failed to load eligible students.");
    }

    return Array.isArray(data.eligible_students) ? data.eligible_students : [];
  };

  const renderCertificateRows = (rows) => {
    if (!certificateResults) {
      return;
    }

    if (!rows.length) {
      certificateResults.innerHTML = '<div class="empty-state">No fully-paid students found.</div>';
      return;
    }

    const bodyRows = rows
      .map((row) => {
        const certificateStatusBadge = row.certificate_generated
          ? `<span class="certificate-pill success">Generated</span><br/><small>${escapeHtml(toDateTimeDisplay(row.certificate_generated_at))}</small>`
          : '<span class="certificate-pill pending">Not Generated</span>';

        let mailStatusBadge = '<span class="certificate-pill pending">Not Sent</span>';
        if (row.mail_sent) {
          const label = row.mail_status === "simulated" ? "Sent (Simulated)" : "Sent";
          mailStatusBadge = `<span class="certificate-pill success">${escapeHtml(label)}</span><br/><small>${escapeHtml(toDateTimeDisplay(row.mail_sent_at))}</small>`;
        } else if (row.mail_status === "failed") {
          mailStatusBadge = `<span class="certificate-pill error">Failed</span><br/><small>${escapeHtml(row.mail_message || "Email failed.")}</small>`;
        }

        return `
          <tr>
            <td>${escapeHtml(row.student_id)}</td>
            <td>${escapeHtml(row.full_name)}</td>
            <td>${escapeHtml(row.email)}</td>
            <td>${escapeHtml(row.course)}</td>
            <td>${escapeHtml(`${Number(row.paid_terms_count || 0)}/${Number(row.required_terms_count || 4)}`)}</td>
            <td>${escapeHtml(`${Math.round(Number(row.total_paid || 0))} / ${Math.round(Number(row.required_total_fees || 0))}`)}</td>
            <td>${escapeHtml(toDateDisplay(row.last_payment_date))}</td>
            <td>${certificateStatusBadge}</td>
            <td>${mailStatusBadge}</td>
            <td>
              <div class="certificate-actions">
                <button type="button" class="certificate-btn generate" data-cert-generate="${escapeHtml(row.student_id)}">
                  Generate
                </button>
                <button
                  type="button"
                  class="certificate-btn mail"
                  data-cert-mail="${escapeHtml(row.student_id)}"
                  ${row.certificate_generated ? "" : "disabled"}
                >
                  ${row.mail_sent ? "Send Again" : "Send Mail"}
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    certificateResults.innerHTML = `
      <div class="certificate-table-wrap">
        <table class="fee-table">
          <thead>
            <tr>
              <th>Student ID</th>
              <th>Name</th>
              <th>Email</th>
              <th>Course</th>
              <th>Paid Terms</th>
              <th>Paid / Total Fees</th>
              <th>Last Payment</th>
              <th>Certificate</th>
              <th>Mail</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  };

  const loadEligibleStudents = async () => {
    setCertificateSearchState(true);
    setCertificateStatus("Loading fully-paid students...");

    try {
      const rows = await fetchEligibleStudents();
      renderCertificateRows(rows);
      setCertificateStatus(`Showing ${rows.length} fully-paid student(s).`, "success");
    } catch (error) {
      renderCertificateRows([]);
      setCertificateStatus(error.message || "Failed to load students.", "error");
    } finally {
      setCertificateSearchState(false);
    }
  };

  const handleGenerateCertificate = async (button, studentId) => {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Generating...";

    try {
      const response = await fetch(`/api/certificates/${encodeURIComponent(studentId)}/generate`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to generate certificate.");
      }

      setCertificateStatus(`Certificate generated for ${studentId}.`, "success");
      if (data.download_url) {
        window.open(data.download_url, "_blank", "noopener");
      }
      await loadEligibleStudents();
    } catch (error) {
      setCertificateStatus(error.message || "Failed to generate certificate.", "error");
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  };

  const handleSendMail = async (button, studentId) => {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Sending...";

    try {
      const response = await fetch(`/api/certificates/${encodeURIComponent(studentId)}/send-email`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to send certificate email.");
      }

      const confirmationText = data.simulated
        ? `Mail simulated for ${studentId}.`
        : `Mail sent for ${studentId}.`;
      setCertificateStatus(confirmationText, "success");
      await loadEligibleStudents();
    } catch (error) {
      setCertificateStatus(error.message || "Failed to send email.", "error");
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  };

  certificateFilterForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadEligibleStudents();
  });

  certificateResetButton?.addEventListener("click", async () => {
    certificateFilterForm?.reset();
    await loadEligibleStudents();
  });

  certificateResults?.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const generateButton = target.closest("button[data-cert-generate]");
    if (generateButton instanceof HTMLButtonElement) {
      const studentId = generateButton.dataset.certGenerate;
      if (studentId) {
        await handleGenerateCertificate(generateButton, studentId);
      }
      return;
    }

    const mailButton = target.closest("button[data-cert-mail]");
    if (mailButton instanceof HTMLButtonElement) {
      const studentId = mailButton.dataset.certMail;
      if (!studentId) {
        return;
      }
      const confirmed = window.confirm(`Send certificate email to ${studentId}?`);
      if (!confirmed) {
        return;
      }
      await handleSendMail(mailButton, studentId);
    }
  });

  document.addEventListener("certificate-view-opened", () => {
    loadEligibleStudents();
  });
}

const courseFeePlansSection = document.querySelector("#balance-fees");
if (courseFeePlansSection) {
  const coursePlanForm = courseFeePlansSection.querySelector("#course-plan-form");
  const coursePlanIdInput = courseFeePlansSection.querySelector("#course-plan-id");
  const coursePlanNameInput = courseFeePlansSection.querySelector("#course-plan-name");
  const coursePlanTotalInput = courseFeePlansSection.querySelector("#course-plan-total");
  const coursePlanDurationInput = courseFeePlansSection.querySelector("#course-plan-duration");
  const coursePlanSaveButton = courseFeePlansSection.querySelector("#course-plan-save-btn");
  const coursePlanClearButton = courseFeePlansSection.querySelector("#course-plan-clear-btn");
  const coursePlanStatus = courseFeePlansSection.querySelector("#course-plan-status");
  const coursePlanResults = courseFeePlansSection.querySelector("#course-plan-results");

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const setCoursePlanStatus = (message, state = "") => {
    if (!coursePlanStatus) {
      return;
    }
    coursePlanStatus.textContent = message;
    coursePlanStatus.classList.remove("success", "error");
    if (state) {
      coursePlanStatus.classList.add(state);
    }
  };

  const readCourseFormValues = () => {
    const totalFees = parseAmount(coursePlanTotalInput?.value || 0);
    return {
      course_name: String(coursePlanNameInput?.value || "").trim(),
      total_fees: totalFees,
      duration: String(coursePlanDurationInput?.value || "").trim(),
    };
  };

  const updateCourseTotalPreview = () => {
    if (!coursePlanTotalInput) {
      return;
    }
    coursePlanTotalInput.value = String(parseAmount(coursePlanTotalInput.value));
  };

  const resetCoursePlanForm = () => {
    coursePlanForm?.reset();
    if (coursePlanIdInput) {
      coursePlanIdInput.value = "";
    }
    if (coursePlanSaveButton) {
      coursePlanSaveButton.textContent = "Save Course";
    }
    updateCourseTotalPreview();
  };

  const fillCoursePlanForm = (coursePlan) => {
    if (coursePlanIdInput) {
      coursePlanIdInput.value = String(coursePlan.id || "");
    }
    if (coursePlanNameInput) {
      coursePlanNameInput.value = String(coursePlan.course_name || "");
    }
    if (coursePlanTotalInput) {
      coursePlanTotalInput.value = String(parseAmount(coursePlan.total_fees));
    }
    if (coursePlanDurationInput) {
      coursePlanDurationInput.value = String(coursePlan.duration || "");
    }
    if (coursePlanSaveButton) {
      coursePlanSaveButton.textContent = "Update Course";
    }
    updateCourseTotalPreview();
    coursePlanNameInput?.focus();
  };

  const renderCoursePlans = (coursePlans) => {
    if (!coursePlanResults) {
      return;
    }

    if (!coursePlans.length) {
      coursePlanResults.innerHTML = '<div class="empty-state">No course plans configured yet.</div>';
      return;
    }

    const rows = coursePlans
      .map(
        (coursePlan) => `
          <tr>
            <td>${escapeHtml(coursePlan.course_name)}</td>
            <td>${escapeHtml(String(parseAmount(coursePlan.total_fees)))}</td>
            <td>${escapeHtml(String(coursePlan.duration || "-"))}</td>
            <td>
              <div class="course-plan-actions">
                <button type="button" class="course-plan-btn edit" data-course-edit="${escapeHtml(String(coursePlan.id))}">Edit</button>
                <button type="button" class="course-plan-btn delete" data-course-delete="${escapeHtml(String(coursePlan.id))}">Delete</button>
              </div>
            </td>
          </tr>
        `,
      )
      .join("");

    coursePlanResults.innerHTML = `
      <div class="fees-results-table-wrap">
        <table class="fees-results-table">
          <thead>
            <tr>
              <th>Course Name</th>
              <th>Total Fees</th>
              <th>Duration</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  };

  const loadCoursePlansForView = async () => {
    setCoursePlanStatus("Loading course plans...");
    const courses = await refreshCoursePlans();
    renderCoursePlans(courses);
    setCoursePlanStatus(`Showing ${courses.length} course plan(s).`, "success");
  };

  coursePlanTotalInput?.addEventListener("change", updateCourseTotalPreview);

  coursePlanClearButton?.addEventListener("click", () => {
    resetCoursePlanForm();
    setCoursePlanStatus("Form cleared. Enter course details and save.");
  });

  coursePlanForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = readCourseFormValues();
    if (!payload.course_name) {
      setCoursePlanStatus("Course name is required.", "error");
      return;
    }
    if (!payload.duration) {
      setCoursePlanStatus("Duration is required.", "error");
      return;
    }

    if (coursePlanSaveButton) {
      coursePlanSaveButton.disabled = true;
      coursePlanSaveButton.textContent = coursePlanIdInput?.value ? "Updating..." : "Saving...";
    }

    try {
      const existingId = Number(coursePlanIdInput?.value || 0);
      const method = existingId > 0 ? "PUT" : "POST";
      const endpoint = existingId > 0 ? `/api/courses/${existingId}` : "/api/courses";
      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to save course fee plan.");
      }

      setCoursePlanStatus(
        `${existingId > 0 ? "Updated" : "Saved"} course plan for ${data.course_name}.`,
        "success",
      );
      resetCoursePlanForm();
      await loadCoursePlansForView();
    } catch (error) {
      setCoursePlanStatus(error.message || "Failed to save course plan.", "error");
    } finally {
      if (coursePlanSaveButton) {
        coursePlanSaveButton.disabled = false;
        if (!coursePlanIdInput?.value) {
          coursePlanSaveButton.textContent = "Save Course";
        }
      }
    }
  });

  coursePlanResults?.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const editButton = target.closest("button[data-course-edit]");
    if (editButton instanceof HTMLButtonElement) {
      const courseId = Number(editButton.dataset.courseEdit || 0);
      if (!courseId) {
        return;
      }
      const coursePlan = cachedCoursePlans.find((item) => Number(item.id) === courseId);
      if (!coursePlan) {
        setCoursePlanStatus("Course plan not found in current list.", "error");
        return;
      }
      fillCoursePlanForm(coursePlan);
      setCoursePlanStatus(`Editing ${coursePlan.course_name}. Update values and save.`);
      return;
    }

    const deleteButton = target.closest("button[data-course-delete]");
    if (!(deleteButton instanceof HTMLButtonElement)) {
      return;
    }

    const courseId = Number(deleteButton.dataset.courseDelete || 0);
    if (!courseId) {
      return;
    }

    const coursePlan = cachedCoursePlans.find((item) => Number(item.id) === courseId);
    if (!coursePlan) {
      setCoursePlanStatus("Course plan not found in current list.", "error");
      return;
    }

    const shouldDelete = window.confirm(`Delete course plan "${coursePlan.course_name}"?`);
    if (!shouldDelete) {
      return;
    }

    deleteButton.disabled = true;
    deleteButton.textContent = "Deleting...";
    try {
      const response = await fetch(`/api/courses/${courseId}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to delete course plan.");
      }
      setCoursePlanStatus(`Deleted course plan for ${coursePlan.course_name}.`, "success");
      if (Number(coursePlanIdInput?.value || 0) === courseId) {
        resetCoursePlanForm();
      }
      await loadCoursePlansForView();
    } catch (error) {
      setCoursePlanStatus(error.message || "Failed to delete course plan.", "error");
    } finally {
      deleteButton.disabled = false;
      deleteButton.textContent = "Delete";
    }
  });

  document.addEventListener("course-plans-updated", (event) => {
    const courses = event?.detail?.courses;
    if (Array.isArray(courses)) {
      renderCoursePlans(courses);
    }
  });

  document.addEventListener("course-fee-plans-view-opened", () => {
    loadCoursePlansForView();
  });

  updateCourseTotalPreview();
}
