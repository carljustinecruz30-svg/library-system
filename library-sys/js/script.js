const $ = (id) => document.getElementById(id);
let apiUnavailableReported = false;
let showAllReturned = false;
const readLocalList = (key, label) => {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(data)) return data;
    console.error(`${label} data is invalid.`);
  } catch (error) {
    console.error(`Could not read ${label}:`, error);
  }
  return null;
};
const reportApiUnavailable = (error) => {
  if (!apiUnavailableReported) console.warn("PHP API unavailable; using this browser's local storage.", error);
  apiUnavailableReported = true;
};
const readList = async (key, label) => {
  let response;
  try {
    response = await fetch(`api.php?resource=${encodeURIComponent(key)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch (error) {
    reportApiUnavailable(error);
    return readLocalList(key, label);
  }
  if (response.status === 404) {
    reportApiUnavailable(new Error("api.php was not found."));
    return readLocalList(key, label);
  }
  if ([405, 501].includes(response.status)) {
    reportApiUnavailable(new Error("The server does not support the library API."));
    return readLocalList(key, label);
  }
  if (!response.ok) {
    console.error(`Could not read ${label}: API returned HTTP ${response.status}.`);
    return null;
  }
  if (!response.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    reportApiUnavailable(new Error("api.php did not return JSON; it may not be running through PHP."));
    return readLocalList(key, label);
  }
  try {
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("API response is not a record list.");
    if (response.headers.get("X-Resource-Initialized") === "0") {
      const legacy = readLocalList(key, label) || [];
      if (legacy.length && !await saveList(key, legacy, label)) return null;
      return legacy;
    }
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (error) {
      console.error(`Could not cache ${label} in this browser:`, error);
    }
    return data;
  } catch (error) {
    console.error(`Invalid response while reading ${label}:`, error);
    return null;
  }
};
const saveList = async (key, data, label) => {
  let response;
  try {
    response = await fetch(`api.php?resource=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(data),
    });
  } catch (error) {
    reportApiUnavailable(error);
    return saveLocalList(key, data, label);
  }
  if (response.status === 404) {
    reportApiUnavailable(new Error("api.php was not found."));
    return saveLocalList(key, data, label);
  }
  if ([405, 501].includes(response.status)) {
    reportApiUnavailable(new Error("The server does not support the library API."));
    return saveLocalList(key, data, label);
  }
  if (!response.ok) {
    console.error(`Could not save ${label}: API returned HTTP ${response.status}.`);
    return false;
  }
  if (!response.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    reportApiUnavailable(new Error("api.php did not return JSON; it may not be running through PHP."));
    return saveLocalList(key, data, label);
  }
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error(`Could not cache ${label} in this browser:`, error);
  }
  return true;
};
const saveLocalList = (key, data, label) => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch (error) {
    console.error(`Could not save ${label}:`, error);
    return false;
  }
};
const notify = (id, text, type = "") => {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.remove("error", "success");
  if (type) el.classList.add(type);
};
const emptyRow = (body, columns, text) => {
  body.innerHTML = `<tr><td colspan="${columns}" class="empty">${text}</td></tr>`;
};
const appendRow = (body, values, actions = []) => {
  const row = document.createElement("tr");
  values.forEach((value) => {
    const cell = document.createElement("td");
    cell.textContent = value == null ? "" : String(value);
    row.appendChild(cell);
  });
  if (actions.length) {
    const cell = document.createElement("td");
    actions.forEach(({ label, className, data, value }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.textContent = label;
      button.dataset[data] = String(value);
      cell.appendChild(button);
    });
    row.appendChild(cell);
  }
  body.appendChild(row);
  return row;
};
const readLibraryLoans = async () => {
  const loans = await readList("libraryLoans", "borrowing records");
  if (loans && loans.some((loan) =>
    !loan || typeof loan.bookCode !== "string" ||
    !["borrowed", "returned"].includes(loan.status)
  )) {
    console.error("Saved borrowing records are invalid.");
    return null;
  }
  return loans;
};
const activeLoansFor = (loans, code) => typeof code === "string"
  ? loans.filter((loan) => loan.status === "borrowed" && loan.bookCode.toLowerCase() === code.toLowerCase())
  : [];
const normalizeName = (name) => name.trim().replace(/\s+/g, " ").toLowerCase();
const formatLoanTime = (timestamp) => {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

function adminLogin(event) {
  event.preventDefault();
  const valid = $("adminUsername").value.trim() === "admin" &&
    $("adminPassword").value.trim() === "admin123";
  if (valid) window.location.href = "admin_dash.html";
  else notify("loginMessage", "Invalid username or password.", "error");
}

function adminLogout() {
  window.location.href = "index.html";
}

async function registerMember(event) {
  event.preventDefault();
  const member = Object.fromEntries(
    ["fullName", "memberId", "email", "phone", "course"]
      .map((field) => [field, $(field).value.trim()])
  );
  const members = await readList("libraryMembers", "registered members");
  if (!members) {
    notify("registrationMessage", "Saved member data could not be read. Please try again.", "error");
    return;
  }
  if (members.some((item) => String(item?.memberId).toLowerCase() === member.memberId.toLowerCase())) {
    notify("registrationMessage", "This member ID is already registered.", "error");
    return;
  }
  if (!await saveList("libraryMembers", [...members, { ...member, id: Date.now(), createdAt: new Date().toISOString() }], "member")) {
    notify("registrationMessage", "Member registration could not be saved. Please try again.", "error");
    return;
  }
  $("memberRegistrationForm").reset();
  window.location.href = "member.html";
}

async function loadMembers() {
  const body = $("memberTableBody");
  if (!body) return;
  const count = $("memberCount");
  const members = await readList("libraryMembers", "registered members");
  if (!members) {
    emptyRow(body, 6, "Saved member data could not be read.");
    count.textContent = "Total Members: unavailable";
    return;
  }
  const memberTotal = document.createElement("strong");
  memberTotal.textContent = String(members.length);
  const memberCountLabel = document.createElement("span");
  memberCountLabel.textContent = "Total Members";
  count.replaceChildren(memberTotal, memberCountLabel);
  body.replaceChildren();
  if (!members.length) return emptyRow(body, 6, "No registered members found.");
  members.forEach((member, index) => appendRow(body, [
    member.memberId, member.fullName, member.email, member.phone, member.course,
  ], [{
    label: "Remove", className: "remove-member-btn", data: "removeMember", value: index,
  }]).querySelector("button").setAttribute("aria-label", `Remove ${member.fullName || "member"}`));
  searchMembers();
}

async function removeMember(event) {
  const button = event.target.closest("[data-remove-member]");
  if (!button) return;
  const index = Number(button.dataset.removeMember);
  const name = button.closest("tr")?.cells[1]?.textContent || "this member";
  if (!Number.isInteger(index) || index < 0 || !window.confirm(`Remove ${name} from the member list?`)) return;
  const members = await readList("libraryMembers", "registered members");
  if (!members) return notify("memberMessage", "Saved member data could not be read. The member was not removed.", "error");
  if (index >= members.length) return notify("memberMessage", "The member list has changed. Refresh and try again.", "error");
  members.splice(index, 1);
  if (!await saveList("libraryMembers", members, "member")) {
    return notify("memberMessage", "The member could not be removed. Please try again.", "error");
  }
  await loadMembers();
  notify("memberMessage", `${name} was removed from the member list.`, "success");
}

function searchMembers() {
  const input = $("searchMember");
  const body = $("memberTableBody");
  if (!input || !body) return;
  body.querySelectorAll("tr").forEach((row) => {
    if (!row.querySelector(".empty")) {
      row.hidden = !row.textContent.toLowerCase().includes(input.value.trim().toLowerCase());
    }
  });
}

async function addBook(event) {
  event.preventDefault();
  const editValue = $("editingBookIndex").value;
  const index = editValue === "" ? -1 : Number(editValue);
  const book = {
    code: $("bookCode").value.trim(),
    title: $("bookTitle").value.trim(),
    author: $("bookAuthor").value.trim(),
    quantity: Number($("bookQuantity").value),
  };
  const books = await readList("libraryBooks", "book inventory");
  if (!books) return notify("inventoryMessage", "Saved inventory could not be read. The book was not saved.", "error");
  if (editValue !== "" && (!Number.isInteger(index) || index < 0 || index >= books.length)) {
    return notify("inventoryMessage", "The inventory has changed. Refresh and try again.", "error");
  }
  if (!Number.isInteger(book.quantity) || book.quantity < 1) {
    return notify("inventoryMessage", "Enter a whole number of copies greater than zero.", "error");
  }
  if (books.some((item, i) => i !== index && typeof item?.code === "string" &&
    item.code.toLowerCase() === book.code.toLowerCase())) {
    return notify("inventoryMessage", "That book code is already in the inventory.", "error");
  }
  const loans = await readLibraryLoans();
  if (!loans) return notify("inventoryMessage", "Saved borrowing records could not be read. The book was not saved.", "error");
  const activeCount = index < 0 ? 0 : activeLoansFor(loans, books[index].code).length;
  if (book.quantity < activeCount) {
    return notify("inventoryMessage", `Copies cannot be less than the ${activeCount} currently borrowed.`, "error");
  }
  const updated = index < 0
    ? [...books, { ...book, id: Date.now(), createdAt: new Date().toISOString() }]
    : books.map((item, i) => i === index ? { ...item, ...book } : item);
  if (!await saveList("libraryBooks", updated, "book inventory")) {
    return notify("inventoryMessage", "The book could not be saved. Please try again.", "error");
  }
  resetBookForm();
  notify("inventoryMessage", index < 0 ? "Book added to inventory." : "Book details updated.", "success");
  await loadInventory();
}

async function loadInventory() {
  const body = $("inventoryTableBody");
  if (!body) return;
  const [books, members, loans] = await Promise.all([
    readList("libraryBooks", "book inventory"),
    readList("libraryMembers", "registered members"),
    readLibraryLoans(),
  ]);
  $("totalMembers").textContent = members ? String(members.length) : "—";
  if (!members) notify("inventoryMessage", "Registered member data could not be read.", "error");
  if (!books || !loans) {
    emptyRow(body, 6, "Saved inventory or borrowing records could not be read.");
    $("totalBooks").textContent = "—";
    return;
  }
  $("totalBooks").textContent = String(books.reduce((sum, book) =>
    sum + (Number.isInteger(book?.quantity) && book.quantity > 0 ? book.quantity : 0), 0
  ));
  body.replaceChildren();
  if (!books.length) emptyRow(body, 6, "No books in inventory yet.");
  books.forEach((book, index) => {
    const available = Math.max(0, book.quantity - activeLoansFor(loans, book.code).length);
    appendRow(body, [book.code, book.title, book.author, book.quantity, available], [
      { label: "Edit", className: "edit-book-btn", data: "editBook", value: index },
      { label: "Remove", className: "remove-book-btn", data: "removeBook", value: index },
    ]);
  });
  loadBorrowedBooks(loans);
}

async function loadDashboard() {
  if (!$("dashboardTotalBooks")) return;
  const [books, members, loans] = await Promise.all([
    readList("libraryBooks", "book inventory"),
    readList("libraryMembers", "registered members"),
    readLibraryLoans(),
  ]);
  const values = {
    dashboardTotalBooks: books?.reduce((sum, book) =>
      sum + (Number.isInteger(book?.quantity) && book.quantity > 0 ? book.quantity : 0), 0
    ),
    dashboardTotalMembers: members?.length,
    dashboardBorrowedBooks: loans?.filter((loan) => loan.status === "borrowed").length,
    dashboardReturnedBooks: loans?.filter((loan) => loan.status === "returned").length,
  };
  const failed = books === null || members === null || loans === null;
  Object.entries(values).forEach(([id, value]) => {
    const element = $(id);
    if (element) element.textContent = failed ? "—" : String(value);
  });
  if (failed) {
    notify("dashboardMessage", "Some dashboard data could not be loaded. Please refresh and try again.", "error");
  }
}

function toggleBookForm(show) {
  if (!show) return resetBookForm();
  resetBookForm();
  $("addBookForm").hidden = false;
  $("bookCode").focus();
}

function resetBookForm() {
  const form = $("addBookForm");
  if (!form) return;
  form.reset();
  form.hidden = true;
  $("editingBookIndex").value = "";
  $("bookCode").disabled = false;
  $("saveBookButton").textContent = "Save Book";
}

async function handleInventoryAction(event) {
  const edit = event.target.closest("[data-edit-book]");
  const remove = event.target.closest("[data-remove-book]");
  if (!edit && !remove) return;
  const index = Number((edit || remove).dataset[edit ? "editBook" : "removeBook"]);
  const books = await readList("libraryBooks", "book inventory");
  if (!books) return notify("inventoryMessage", "Saved inventory could not be read. Please try again.", "error");
  if (!Number.isInteger(index) || index < 0 || index >= books.length) {
    return notify("inventoryMessage", "The inventory has changed. Refresh and try again.", "error");
  }
  const book = books[index];
  if (edit) {
    $("bookCode").value = book.code;
    $("bookCode").disabled = true;
    $("bookTitle").value = book.title;
    $("bookAuthor").value = book.author;
    $("bookQuantity").value = String(book.quantity);
    $("editingBookIndex").value = String(index);
    $("saveBookButton").textContent = "Update Book";
    $("addBookForm").hidden = false;
    $("bookTitle").focus();
    return;
  }
  const loans = await readLibraryLoans();
  if (!loans) return notify("inventoryMessage", "Borrowing records could not be read. The book was not removed.", "error");
  if (activeLoansFor(loans, book.code).length) {
    return notify("inventoryMessage", "Return all borrowed copies before removing this book.", "error");
  }
  if (!window.confirm(`Remove "${book.title}" from the inventory?`)) return;
  books.splice(index, 1);
  if (!await saveList("libraryBooks", books, "book inventory")) {
    return notify("inventoryMessage", "The book could not be removed. Please try again.", "error");
  }
  notify("inventoryMessage", "Book removed from inventory.", "success");
  await loadInventory();
}

function loadBorrowedBooks(loans) {
  const body = $("borrowedBooksTableBody");
  if (!body) return;
  const active = loans.map((loan, index) => ({ loan, index }))
    .filter(({ loan }) => loan.status === "borrowed");
  $("currentlyBorrowed").textContent = String(active.length);
  const now = new Date();
  $("returnedThisMonth").textContent = String(loans.filter((loan) => {
    const date = new Date(loan.returnedAt);
    return loan.status === "returned" && loan.returnedAt &&
      date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  }).length);

  body.replaceChildren();
  if (!active.length) emptyRow(body, 7, "No borrowed books yet.");
  active.forEach(({ loan, index }) => appendRow(body, [
    loan.borrowerName, loan.bookTitle, loan.borrowDate, formatLoanTime(loan.createdAt),
    loan.dueDate, "Borrowed",
  ], [{ label: "Return", className: "return-book-btn", data: "returnLoan", value: index }]));
  searchBorrowedBooks();

  const returnedBody = $("recentlyReturnedTableBody");
  if (!returnedBody) return;
  const returnedLoans = loans.filter((loan) => loan.status === "returned");
  const returned = (showAllReturned ? returnedLoans : returnedLoans.slice(-5)).reverse();
  returnedBody.replaceChildren();
  if (!returned.length) emptyRow(returnedBody, 5, "No returned books yet.");
  returned.forEach((loan) => appendRow(returnedBody, [
    loan.borrowerName, loan.bookTitle, loan.returnedAt?.slice(0, 10),
    formatLoanTime(loan.returnedAt), "Returned",
  ]));
  const toggle = document.querySelector("[data-toggle-returned]");
  if (toggle) {
    toggle.textContent = showAllReturned ? "Show Recent" : "View All";
    toggle.setAttribute("aria-expanded", String(showAllReturned));
  }
}

function searchBorrowedBooks() {
  const input = $("borrowedBookSearch");
  const body = $("borrowedBooksTableBody");
  if (!input || !body) return;
  body.querySelector(".search-empty")?.remove();
  const rows = [...body.querySelectorAll("tr")].filter((row) => !row.querySelector(".empty"));
  const query = input.value.trim().toLowerCase();
  let visible = 0;
  rows.forEach((row) => {
    row.hidden = !row.textContent.toLowerCase().includes(query);
    if (!row.hidden) visible++;
  });
  if (query && rows.length && !visible) {
    emptyRow(body, 7, "No borrowed books match your search.");
    body.lastElementChild.classList.add("search-empty");
  }
}

async function toggleReturnedLogs() {
  showAllReturned = !showAllReturned;
  await loadInventory();
}

async function clearReturnedLogs() {
  const loans = await readLibraryLoans();
  if (!loans) return notify("inventoryMessage", "Borrowing records could not be read. Returned logs were not cleared.", "error");
  const returnedCount = loans.filter((loan) => loan.status === "returned").length;
  if (!returnedCount) return notify("inventoryMessage", "There are no returned logs to clear.", "error");
  if (!window.confirm(`Clear all ${returnedCount} returned log${returnedCount === 1 ? "" : "s"}? This cannot be undone.`)) return;
  const activeLoans = loans.filter((loan) => loan.status !== "returned");
  if (!await saveList("libraryLoans", activeLoans, "borrowing record")) {
    return notify("inventoryMessage", "Returned logs could not be cleared. Please try again.", "error");
  }
  notify("inventoryMessage", `${returnedCount} returned log${returnedCount === 1 ? "" : "s"} cleared.`, "success");
  await loadInventory();
}

async function returnBook(event) {
  const button = event.target.closest("[data-return-loan]");
  if (!button) return;
  const loans = await readLibraryLoans();
  const index = Number(button.dataset.returnLoan);
  if (!loans || !loans[index] || loans[index].status !== "borrowed") {
    return notify("inventoryMessage", "Borrowing record could not be updated. Refresh and try again.", "error");
  }
  loans[index] = { ...loans[index], status: "returned", returnedAt: new Date().toISOString() };
  if (!await saveList("libraryLoans", loans, "borrowing record")) {
    return notify("inventoryMessage", "The book could not be marked as returned. Please try again.", "error");
  }
  notify("inventoryMessage", "Book marked as returned.", "success");
  await loadInventory();
}

async function loadBorrowCatalog() {
  const list = $("availableBooksList");
  if (!list) return;
  const [books, loans] = await Promise.all([
    readList("libraryBooks", "book inventory"),
    readLibraryLoans(),
  ]);
  if (!books || !loans) {
    list.innerHTML = '<p class="book-list-empty">The book inventory or borrowing records could not be read.</p>';
    return;
  }
  list.replaceChildren();
  if (!books.length) {
    list.innerHTML = '<p class="book-list-empty">No books have been added to the inventory.</p>';
    return;
  }
  books.forEach((book) => {
    if (!book || typeof book.code !== "string") return;
    const available = Math.max(0, book.quantity - activeLoansFor(loans, book.code).length);
    const card = document.createElement("article");
    card.className = "available-book";
    const title = document.createElement("h4");
    title.textContent = book.title;
    const details = document.createElement("p");
    details.textContent = `${book.author} · ${book.code}`;
    const stock = document.createElement("p");
    stock.className = "book-stock";
    stock.textContent = `${available} ${available === 1 ? "copy" : "copies"} available`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "select-book-btn";
    button.dataset.borrowBook = book.code;
    button.textContent = "I want to borrow this";
    button.disabled = available === 0;
    card.append(title, details, stock, button);
    list.appendChild(card);
  });
  searchBorrowCatalog();
}

async function selectBook(event) {
  const button = event.target.closest("[data-borrow-book]");
  if (!button) return;
  const books = await readList("libraryBooks", "book inventory");
  const book = books?.find((item) => item.code === button.dataset.borrowBook);
  const loans = await readLibraryLoans();
  if (!book || !loans) return showBorrowMessage("The book or borrowing records could not be read.", "error");
  const available = book.quantity - activeLoansFor(loans, book.code).length;
  if (available < 1) {
    showBorrowMessage("There are no available copies of this book.", "error");
    return loadBorrowCatalog();
  }
  const info = $("selectedBookInfo");
  info.replaceChildren();
  const title = document.createElement("h3");
  title.textContent = book.title;
  info.append(title);
  [`Author: ${book.author}`, `Book code: ${book.code}`,
    `${available} ${available === 1 ? "copy" : "copies"} available`].forEach((text) => {
    const p = document.createElement("p");
    p.textContent = text;
    info.appendChild(p);
  });
  info.classList.add("selected-book");
  info.dataset.bookCode = book.code;
  $("confirmBorrowButton").disabled = false;
  showBorrowMessage("");
  $("borrowerName").focus();
}

async function confirmBorrow(event) {
  event.preventDefault();
  const info = $("selectedBookInfo");
  const code = info.dataset.bookCode;
  if (!code) return showBorrowMessage("Choose a book from the available list first.", "error");
  const borrowDate = $("borrowDate").value;
  const dueDate = $("dueDate").value;
  if (dueDate < borrowDate) return showBorrowMessage("The due date cannot be before the borrow date.", "error");
  const memberId = $("borrowerId").value.trim();
  const borrowerName = $("borrowerName").value.trim();
  const members = await readList("libraryMembers", "registered members");
  if (!members) return showBorrowMessage("Registered members could not be checked. Please try again.", "error");
  const member = members.find((item) =>
    String(item?.memberId ?? "").trim().toLowerCase() === memberId.toLowerCase()
  );
  if (!member) return showBorrowMessage("This Member ID is not registered. Register the member before borrowing.", "error");
  if (normalizeName(String(member.fullName || "")) !== normalizeName(borrowerName)) {
    return showBorrowMessage("The member name does not match this Member ID.", "error");
  }
  const books = await readList("libraryBooks", "book inventory");
  const book = books?.find((item) => item.code === code);
  const loans = await readLibraryLoans();
  if (!book || !loans) return showBorrowMessage("The inventory or borrowing records could not be read.", "error");
  if (book.quantity - activeLoansFor(loans, book.code).length < 1) {
    showBorrowMessage("There are no available copies of this book.", "error");
    return loadBorrowCatalog();
  }
  const loan = {
    bookCode: book.code, bookTitle: book.title,
    borrowerName: member.fullName, borrowerId: String(member.memberId),
    borrowDate, dueDate, status: "borrowed", createdAt: new Date().toISOString(),
  };
  if (!await saveList("libraryLoans", [...loans, loan], "borrowing record")) {
    return showBorrowMessage("The book could not be borrowed. Please try again.", "error");
  }
  $("borrowForm").reset();
  info.dataset.bookCode = "";
  info.classList.remove("selected-book");
  info.innerHTML = '<div class="big-book">📚</div><h3>No book selected</h3><p>Select a book from the available list.</p>';
  $("confirmBorrowButton").disabled = true;
  setDefaultBorrowDate();
  showBorrowMessage("Book borrowed successfully.", "success");
  loadBorrowCatalog();
}

function showBorrowMessage(text, type = "") {
  notify("borrowMessage", text, type);
}

function searchBorrowCatalog() {
  const input = $("bookSearch");
  const list = $("availableBooksList");
  if (!input || !list) return;
  const cards = [...list.querySelectorAll(".available-book")];
  let visible = 0;
  cards.forEach((card) => {
    card.hidden = !card.textContent.toLowerCase().includes(input.value.trim().toLowerCase());
    if (!card.hidden) visible++;
  });
  let empty = list.querySelector(".no-search-results");
  if (cards.length && !visible) {
    if (!empty) {
      empty = document.createElement("p");
      empty.className = "book-list-empty no-search-results";
      empty.textContent = "No books match your search.";
      list.appendChild(empty);
    }
  } else empty?.remove();
}

function setDefaultBorrowDate() {
  const input = $("borrowDate");
  if (!input || input.value) return;
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  input.value = today.toISOString().slice(0, 10);
}

$("adminLoginForm")?.addEventListener("submit", adminLogin);
const registrationForm = $("memberRegistrationForm");
if (registrationForm && (!registrationForm.hasAttribute("data-native-post") || window.location.protocol === "file:")) {
  registrationForm.addEventListener("submit", registerMember);
}
$("searchMember")?.addEventListener("input", searchMembers);
$("memberTableBody")?.addEventListener("click", removeMember);
$("addBookForm")?.addEventListener("submit", addBook);
document.querySelector("[data-open-book-form]")?.addEventListener("click", () => toggleBookForm(true));
document.querySelector("[data-close-book-form]")?.addEventListener("click", () => toggleBookForm(false));
$("inventoryTableBody")?.addEventListener("click", handleInventoryAction);
$("borrowedBooksTableBody")?.addEventListener("click", returnBook);
document.querySelector("[data-clear-returned-logs]")?.addEventListener("click", clearReturnedLogs);
document.querySelector("[data-toggle-returned]")?.addEventListener("click", toggleReturnedLogs);
$("borrowedBookSearch")?.addEventListener("input", searchBorrowedBooks);
$("borrowForm")?.addEventListener("submit", confirmBorrow);
$("availableBooksList")?.addEventListener("click", selectBook);
$("bookSearch")?.addEventListener("input", searchBorrowCatalog);
loadMembers();
loadInventory();
loadDashboard();
loadBorrowCatalog();
setDefaultBorrowDate();

const registrationErrorMessages = {
  missing: "Complete all member fields before registering.",
  email: "Enter a valid email address.",
  duplicate: "This member ID is already registered.",
  storage: "Member registration could not be saved. Please try again.",
};
const registrationError = new URLSearchParams(window.location.search).get("registrationError");
if (registrationError && registrationErrorMessages[registrationError]) {
  notify("registrationMessage", registrationErrorMessages[registrationError], "error");
}
if (new URLSearchParams(window.location.search).get("registered") === "1") {
  notify("memberMessage", "Member registered successfully.", "success");
}
