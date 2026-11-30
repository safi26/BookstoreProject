import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, concat, concatMap, forkJoin, from, map, of, Subscription, toArray } from 'rxjs';
import { AuthService } from './auth.service';
import {
  ApiCartItem,
  ApiCashDrawer,
  ApiBestSellingItemsReport,
  ApiCategory,
  ApiCourseSupplyBundle,
  ApiDailySalesReport,
  ApiItem,
  ApiItemVariant,
  ApiSaleReceipt,
  ApiStaffCartItemPriceChange,
  ApiStaffCartItemRemoval,
  CheckoutPayload,
  CustomerDiscountRequest,
  CustomerDiscountType,
  ExemptionSettings,
  PaymentMethod,
  ItemPayload,
  ItemVariantPayload,
  StoreApiService
} from './store-api.service';

interface CategoryDiscountDraft {
  type: 'none' | 'percent' | 'dollar';
  value: number;
}

const EXEMPTION_FIELDS: (keyof ExemptionSettings)[] = ['tax_exempt', 'student_discount_exempt'];

interface Book {
  id: number;
  title: string;
  author: string;
  category: string;
  categoryId: number;
  itemCode: string;
  price: number;
  quantity: number;
  isbn: string;
  coverUrl: string;
  coverFailed: boolean;
  isProductImage: boolean;
  badge: string;
  taxExempt: boolean;
  studentDiscountExempt: boolean;
  // True when the matching flag above was set by the category, not on the item itself.
  taxExemptFromCategory: boolean;
  studentDiscountExemptFromCategory: boolean;
  variants: ApiItemVariant[];
}

interface VariantDraft {
  size: ApiItemVariant['size'];
  color: ApiItemVariant['color'];
  quantity: number;
}

interface BookDraft {
  title: string;
  author: string;
  category: string;
  itemCode: string;
  price: number;
  quantity: number;
  isbn: string;
  badge: string;
  taxExempt: boolean;
  studentDiscountExempt: boolean;
}

interface BagItem {
  book: Book;
  quantity: number;
  cartItemId: number;
  variantSize: string | null;
  variantColor: string | null;
  subtotal: number;
  discountAmount: number;
  customerDiscountAmount: number;
  taxAmount: number;
}

interface ReceiptItem {
  title: string;
  itemCode: string;
  quantity: number;
  unitPrice: number;
  discountType: 'none' | 'percent' | 'dollar';
  discountValue: number;
  discountAmount: number;
  lineTotal: number;
  taxAmount: number;
  totalWithTax: number;
}

interface SaleReceipt {
  number: string;
  issuedAt: string;
  items: ReceiptItem[];
  subtotal: number;
  discountTotal: number;
  customerDiscountLabel: string;
  customerDiscountAmount: number;
  taxAmount: number;
  total: number;
  voucherCode: string;
  voucherAmount: number;
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  changeDue?: number;
}

@Component({
  selector: 'app-bookstore-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './bookstore-dashboard.component.html',
  styleUrls: []
})
export class BookstoreDashboardComponent {
  private readonly authService = inject(AuthService);
  private readonly storeApi = inject(StoreApiService);
  private readonly router = inject(Router);

  readonly signedInRole = this.authService.currentRole ?? 'Student';
  readonly isManager = this.signedInRole === 'Manager';
  readonly isStudent = this.signedInRole === 'Student';
  readonly isOperator = this.signedInRole === 'Operator';
  readonly canCheckout = this.isStudent || this.isOperator || this.isManager;
  categories: string[] = ['All items'];
  categoryRecords: ApiCategory[] = [];
  courseSupplyBundles: ApiCourseSupplyBundle[] = [];
  books: Book[] = [];
  loading = true;
  apiError = '';

  searchTerm = '';
  itemCodeQuery = '';
  itemCodeMessage = '';
  itemCodeSuggestionSelected = false;
  activeItemCodeIndex = -1;
  selectedCategory = 'All items';
  showCategoryCreator = false;
  categoryDraft = '';
  categoryError = '';
  creatingCategory = false;
  deletingCategory = false;
  courseBundleDraftName = '';
  courseBundleDraftNumber = '';
  courseNumberQuery = '';
  showAllBundles = false;
  courseMatches: ApiCourseSupplyBundle[] = [];
  lookupMessage = '';
  private courseRequest?: Subscription;

  courseBundleDraftItemIds: number[] = [];
  editingCourseBundleId: number | null = null;
  courseBundleSaving = false;
  courseBundleAddingId: number | null = null;
  courseBundleMessage = '';
  courseBundleError = '';
  cashDrawer: ApiCashDrawer | null = null;
  cashDrawerBalanceDraft: number | null = null;
  cashDrawerThresholdDraft: number | null = null;
  cashDrawerLoading = false;
  cashDrawerSaving = false;
  cashDrawerError = '';
  cashDrawerMessage = '';
  showBookEditor = false;
  editingBookId: number | null = null;
  bookDraft: BookDraft = this.createBookDraft();
  bag: BagItem[] = [];
  bagCustomerDiscountLabel = '';
  cartLoading = false;
  private cartRequestId = 0;
  studentIdInput = '';
  appliedStudentId = '';
  studentIdError = '';
  studentDiscountNotApplicable = false;
  appliedStudentDiscountPercent = 0;
  appliedVoucherId = '';
  appliedVoucherBalance = 0;
  useEmployeeDiscount = false;
  staffAuthorization: string | null = null;
  showStaffPinDialog = false;
  staffIdInput = '';
  staffPinInput = '';
  staffPinError = '';
  staffPinSubmitting = false;
  private pendingStaffAction: 'student-id' | 'employee-discount' | 'checkout' | 'remove-cart-item' | 'change-item-price' | null = null;
  private pendingCartItemId: number | null = null;
  staffCartItemRemovalLoading = false;
  staffItemPriceChangeLoading = false;
  staffItemPriceDraft: number | null = null;
  staffItemPriceReason = '';
  selectedVariantIds: Record<number, number | null> = {};
  showVariantManager = false;
  managedVariantBook: Book | null = null;
  variantDrafts: Record<number, VariantDraft> = {};
  newVariantDraft: VariantDraft = this.createVariantDraft();
  variantError = '';
  variantSaving = false;
  bagMessage = '';
  checkoutMessage = '';
  showBag = false;
  showSalesHistory = false;
  salesHistoryLoading = false;
  salesHistoryError = '';
  salesSearch = '';
  salesHistory: SaleReceipt[] = [];
  showDailySalesReport = false;
  dailySalesReportLoading = false;
  dailySalesReportError = '';
  dailySalesReport: ApiDailySalesReport | null = null;
  dailySalesReceipts: SaleReceipt[] = [];
  dailySalesReportDate = this.localDateInputValue(new Date());
  showBestSellingItemsReport = false;
  bestSellingItemsReportLoading = false;
  bestSellingItemsReportError = '';
  bestSellingItemsReport: ApiBestSellingItemsReport | null = null;
  bestSellingStartDate = this.localDateInputValue(new Date());
  bestSellingEndDate = this.localDateInputValue(new Date());
  paymentMethod: PaymentMethod = 'cash';
  cashReceived: number | null = null;
  showCardDialog = false;
  cardholderName = '';
  cardNumber = '';
  cardExpiryMonth = '';
  cardExpiryYear = '';
  cardCvv = '';
  cardCvvFocused = false;
  readonly cardExpiryYears = Array.from(
    { length: 16 },
    (_, index) => new Date().getFullYear() + index
  );
  private readonly itemIllustrationGraphics: Record<string, string> = {
    'Campus Hoodie': `
      <path d="M235 150c12-29 34-45 65-45s53 16 65 45l52 28 49 58-43 44-34-31v181H211V249l-34 31-43-44 49-58z"
        fill="#315e4a" stroke="#19352f" stroke-width="9" stroke-linejoin="round"/>
      <path d="M270 116c4 41 54 41 60 0" fill="none" stroke="#d6e3da" stroke-width="11"/>
      <path d="M300 160v66m-20-53 20 29 20-29" fill="none" stroke="#d6e3da" stroke-width="7" stroke-linecap="round"/>
      <path d="M246 333v56q54 35 108 0v-56" fill="#234638" stroke="#19352f" stroke-width="7" stroke-linejoin="round"/>
      <path d="M148 240l-25 25 30 30 31-29m268-26 25 25-30 30-31-29M220 404h160"
        fill="none" stroke="#19352f" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    'Scientific Calculator Sleeve': `
      <rect x="202" y="102" width="196" height="416" rx="24" fill="#435a4f" stroke="#19352f" stroke-width="10"/>
      <rect x="226" y="132" width="148" height="92" rx="8" fill="#d8e5cf" stroke="#19352f" stroke-width="7"/>
      <text x="358" y="194" text-anchor="end" fill="#19352f" font-family="monospace" font-size="38">2.718</text>
      <g fill="#f0f4ef" stroke="#19352f" stroke-width="5">
        <rect x="225" y="248" width="38" height="38" rx="8"/><rect x="277" y="248" width="38" height="38" rx="8"/><rect x="329" y="248" width="38" height="38" rx="8"/>
        <rect x="225" y="300" width="38" height="38" rx="8"/><rect x="277" y="300" width="38" height="38" rx="8"/><rect x="329" y="300" width="38" height="38" rx="8"/>
        <rect x="225" y="352" width="38" height="38" rx="8"/><rect x="277" y="352" width="38" height="38" rx="8"/><rect x="329" y="352" width="38" height="38" rx="8"/>
        <rect x="225" y="404" width="38" height="38" rx="8"/><rect x="277" y="404" width="38" height="38" rx="8"/><rect x="329" y="404" width="38" height="38" rx="8"/>
      </g>
      <g fill="#315e4a">
        <circle cx="244" cy="267" r="6"/><circle cx="296" cy="267" r="6"/><circle cx="348" cy="267" r="6"/>
        <circle cx="244" cy="319" r="6"/><circle cx="296" cy="319" r="6"/><circle cx="348" cy="319" r="6"/>
        <circle cx="244" cy="371" r="6"/><circle cx="296" cy="371" r="6"/><circle cx="348" cy="371" r="6"/>
        <circle cx="244" cy="423" r="6"/><circle cx="296" cy="423" r="6"/><circle cx="348" cy="423" r="6"/>
      </g>
    `
  };
  private readonly itemIllustrations: Record<string, string> = {
    'Trail Mix': '🥜',
    'Cinnamon Oat Bites': '🍪',
    'Fruit Leather Sticks': '🍓',
    'Cold Brew': '🧋',
    'Sparkling Lemonade': '🍋',
    'Iced Tea': '🍹',
    'Premium Notebook': '📓',
    'Mechanical Pencil Set': '✏️',
    'Sticky Note Pack': '🗒️',
    'Blue Book Exam Pad': '📝',
    'Scientific Calculator Sleeve': '🧮',
    'Highlighter Trio': '🖍️',
    'Watercolor Set': '🎨',
    'Sketchbook Pack': '📒',
    'Brush Kit': '🖌️',
    'Campus Hoodie': '🧥',
    'Cotton Crew Socks': '🧦',
    'Canvas Tote Bag': '👜',
    'Lab Manual Binder': '📕',
    'USB Drive 32GB': '💾',
    'Three-Ring Binder Set': '🗂️'
  };
  private readonly categoryIllustrations: Record<string, string> = {
    'Snacks': '🥨',
    'Drinks': '🥤',
    'Stationery': '📚',
    'Exam Supplies': '📝',
    'Art Supplies': '🎨',
    'Apparel': '🧥',
    'Course Supplies': '📚',
    'Books': '📖'
  };
  processingPayment = false;
  receipt: SaleReceipt | null = null;
  showReceipt = false;
  editorError = '';
  settingsError = '';
  settingsSaving = false;
  settingsSavedMessage = '';
  private settingsSavedTimer: ReturnType<typeof setTimeout> | undefined;
  // Exemption checkbox changes wait here until the manager selects Save changes.
  private readonly pendingCategorySettings = new Map<number, ExemptionSettings>();
  private readonly pendingItemSettings = new Map<number, ExemptionSettings>();
  categoryDiscountDrafts: Record<number, CategoryDiscountDraft> = {};
  categoryDiscountSavingIds = new Set<number>();
  categoryDiscountErrors: Record<number, string> = {};
  cancellingTransaction = false;
  readonly apparelSizes: ApiItemVariant['size'][] = [
    'XS', 'S', 'M', 'L', 'XL', 'XXL', 'Unspecified'
  ];
  readonly apparelColors: ApiItemVariant['color'][] = [
    'Blue', 'Green', 'Black', 'Grey', 'Red'
  ];

  constructor() {
    this.loadCatalog();
    if (this.isManager || this.isOperator) {
      this.loadCashDrawer();
    }
  }

  saveCashDrawerSettings(): void {
    const balance = Number(this.cashDrawerBalanceDraft);
    const threshold = Number(this.cashDrawerThresholdDraft);
    if (
      !this.isManager ||
      this.cashDrawerSaving ||
      this.cashDrawerBalanceDraft === null ||
      this.cashDrawerThresholdDraft === null ||
      !Number.isFinite(balance) ||
      !Number.isFinite(threshold) ||
      balance < 0 ||
      threshold < 0 ||
      balance > 99999999.99 ||
      threshold > 99999999.99 ||
      Math.abs(balance * 100 - Math.round(balance * 100)) >= 0.00000001 ||
      Math.abs(threshold * 100 - Math.round(threshold * 100)) >= 0.00000001
    ) {
      this.cashDrawerError = 'Enter non-negative amounts with at most two decimal places.';
      return;
    }

    this.cashDrawerSaving = true;
    this.cashDrawerError = '';
    this.cashDrawerMessage = '';
    this.storeApi.updateCashDrawer(balance, threshold).subscribe({
      next: drawer => {
        this.applyCashDrawer(drawer);
        this.cashDrawerSaving = false;
        this.cashDrawerMessage = 'Cash drawer settings saved.';
      },
      error: error => {
        this.cashDrawerSaving = false;
        this.cashDrawerError = this.getApiError(error, 'Could not save cash drawer settings.');
      }
    });
  }

  private loadCashDrawer(staffAuthorization: string | null = null): void {
    this.cashDrawerLoading = true;
    this.cashDrawerError = '';
    this.storeApi.getCashDrawer(staffAuthorization).subscribe({
      next: drawer => {
        this.applyCashDrawer(drawer);
        this.cashDrawerLoading = false;
      },
      error: error => {
        this.cashDrawerLoading = false;
        this.cashDrawerError = this.getApiError(error, 'Could not load cash drawer status.');
      }
    });
  }

  private applyCashDrawer(drawer: ApiCashDrawer): void {
    this.cashDrawer = drawer;
    this.cashDrawerBalanceDraft = Number(drawer.balance);
    this.cashDrawerThresholdDraft = Number(drawer.low_change_threshold);
  }

  get filteredBooks(): Book[] {
    const query = this.searchTerm.trim().toLowerCase();

    return this.books.filter(book => {
      const matchesCategory = this.selectedCategory === 'All items' || book.category === this.selectedCategory;
      const matchesSearch = !query ||
        `${book.title} ${book.author} ${book.category} ${book.itemCode}`.toLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }

  get filteredSales(): SaleReceipt[] {
    const query = this.salesSearch.trim().toLowerCase();
    if (!query) {
      return this.salesHistory;
    }

    return this.salesHistory.filter(sale =>
      `${sale.number} ${sale.issuedAt} ${sale.items.map(item => `${item.title} ${item.itemCode}`).join(' ')}`
        .toLowerCase()
        .includes(query)
    );
  }

  get categoryPreviewBooks(): Book[] {
    const categoryItems = this.books.filter(book =>
      this.selectedCategory === 'All items' || book.category === this.selectedCategory
    );
    return categoryItems.slice(0, 4);
  }

  lookupCourse(query: string): void {
    this.courseRequest?.unsubscribe();
    this.courseNumberQuery = query;
    if (query.trim()) this.showAllBundles = false;
    this.courseMatches = [];
    this.lookupMessage = '';
    if (!query.trim()) return;

    this.lookupMessage = 'Looking up supplies…';
    this.courseRequest = this.storeApi.lookupCourseSupplies(query).subscribe({
      next: bundles => {
        this.courseMatches = bundles;
        this.lookupMessage = bundles.length ? '' : 'No bundles match this course number.';
      },
      error: () => { this.lookupMessage = 'Could not look up supplies. Please try again.'; }
    });
  }

  ngOnDestroy(): void {
    this.courseRequest?.unsubscribe();
  }

  get courseBundleEligibleBooks(): Book[] {
    return this.books.filter(book => !this.isApparel(book));
  }

  get unsavedSettingsCount(): number {
    return [...this.pendingCategorySettings.values(), ...this.pendingItemSettings.values()]
      .reduce((count, settings) => count + Object.keys(settings).length, 0);
  }

  get selectedCategoryTaxExempt(): boolean {
    const categoryId = this.categoryIds.get(this.selectedCategory);
    return categoryId !== undefined && this.categorySetting(categoryId, 'tax_exempt');
  }

  get selectedCategoryStudentDiscountExempt(): boolean {
    const categoryId = this.categoryIds.get(this.selectedCategory);
    return categoryId !== undefined && this.categorySetting(categoryId, 'student_discount_exempt');
  }

  get selectedCategoryEmployeeDiscountExempt(): boolean {
    const categoryId = this.categoryIds.get(this.selectedCategory);
    return categoryId !== undefined && this.categorySetting(categoryId, 'employee_discount_exempt');
  }

  // True when the item's category has this exemption on, so the item checkbox is locked and checked.
  isCategoryExempt(book: Book, field: keyof ExemptionSettings): boolean {
    return this.categorySetting(book.categoryId, field);
  }

  isItemSettingChecked(book: Book, field: keyof ExemptionSettings): boolean {
    return this.isCategoryExempt(book, field) ||
      (this.pendingItemSettings.get(book.id)?.[field] ?? this.itemOwnSetting(book, field));
  }

  hasUnsavedItemSetting(book: Book, field: keyof ExemptionSettings): boolean {
    return this.pendingItemSettings.get(book.id)?.[field] !== undefined;
  }

  hasUnsavedCategorySetting(field: keyof ExemptionSettings): boolean {
    const categoryId = this.categoryIds.get(this.selectedCategory);
    return categoryId !== undefined &&
      this.pendingCategorySettings.get(categoryId)?.[field] !== undefined;
  }

  setCategorySetting(field: keyof ExemptionSettings, event: Event): void {
    const categoryId = this.categoryIds.get(this.selectedCategory);
    const target = event.target;
    if (!this.isManager || categoryId === undefined || !(target instanceof HTMLInputElement)) {
      return;
    }

    const saved = this.categoryDiscountsById.get(categoryId)?.[field] ?? false;
    this.stageSetting(this.pendingCategorySettings, categoryId, field, target.checked, saved);
  }

  setItemSetting(book: Book, field: keyof ExemptionSettings, event: Event): void {
    const target = event.target;
    if (!this.isManager || !(target instanceof HTMLInputElement)) {
      return;
    }

    this.stageSetting(
      this.pendingItemSettings, book.id, field, target.checked, this.itemOwnSetting(book, field)
    );
  }

  saveSettings(): void {
    if (!this.isManager || this.settingsSaving || this.unsavedSettingsCount === 0) {
      return;
    }

    // Each request clears its own pending entry, so a partial failure keeps only the failed changes.
    // Items save first so they are recorded as the item's own choice; the category saves after
    // and skips them, so checking both in one save cannot cancel either out.
    const requests = [
      ...[...this.pendingItemSettings].map(([itemId, settings]) =>
        this.storeApi.updateItemSettings(itemId, settings).pipe(
          map(item => {
            const book = this.books.find(candidate => candidate.id === itemId);
            if (book) {
              this.applyItemExemptions(book, item);
            }
            this.pendingItemSettings.delete(itemId);
            return true;
          }),
          catchError(() => of(false))
        )
      ),
      ...[...this.pendingCategorySettings].map(([categoryId, settings]) =>
        this.storeApi.updateCategorySettings(categoryId, settings).pipe(
          map(category => {
            this.applyCategory(category);
            for (const field of EXEMPTION_FIELDS) {
              if (settings[field] !== undefined) {
                this.mirrorCategoryCascade(categoryId, field, category[field]);
              }
            }
            this.pendingCategorySettings.delete(categoryId);
            return true;
          }),
          catchError(() => of(false))
        )
      )
    ];

    this.settingsSaving = true;
    this.settingsError = '';
    concat(...requests).pipe(toArray()).subscribe(results => {
      this.settingsSaving = false;
      if (results.every(Boolean)) {
        this.showSettingsSaved();
      } else {
        this.settingsError = 'Some changes could not be saved. They are still marked as unsaved.';
      }
    });
  }

  discardSettings(): void {
    if (this.settingsSaving) {
      return;
    }

    this.pendingCategorySettings.clear();
    this.pendingItemSettings.clear();
    this.settingsError = '';
  }

  isBookTaxExempt(book: Book): boolean {
    return book.taxExempt || (this.categoryTaxExemptById.get(book.categoryId) ?? false);
  }

  get matchingItemCodes(): Book[] {
    const query = this.itemCodeQuery.trim().toLowerCase();
    if (!this.isStudent || !query || this.itemCodeSuggestionSelected) {
      return [];
    }

    return this.books
      .filter(book =>
        book.itemCode.toLowerCase().startsWith(query) ||
        book.title.toLowerCase().includes(query)
      )
      .slice(0, 6);
  }

  get hasNoItemSearchMatches(): boolean {
    return this.isStudent &&
      !this.loading &&
      !!this.itemCodeQuery.trim() &&
      !this.itemCodeSuggestionSelected &&
      !this.matchingItemCodes.length;
  }

  get activeItemCodeSuggestionId(): string | null {
    const book = this.matchingItemCodes[this.activeItemCodeIndex];
    return book ? `item-code-option-${book.id}` : null;
  }

  get bagCount(): number {
    return this.bag.reduce((count, item) => count + item.quantity, 0);
  }

  get bagSubtotal(): number {
    return this.bag.reduce(
      (total, item) => total + this.discountedLineSubtotalCents(item),
      0
    ) / 100;
  }

  get bagOriginalSubtotal(): number {
    return this.bag.reduce(
      (total, item) => total + this.originalLineSubtotalCents(item),
      0
    ) / 100;
  }

  get bagDiscountTotal(): number {
    return this.bag.reduce(
      (total, item) => total + this.discountAmountCents(item),
      0
    ) / 100;
  }

  get bagTax(): number {
    return this.bag.reduce((total, item) => total + Math.round(item.taxAmount * 100), 0) / 100;
  }

  get bagCustomerDiscount(): number {
    return this.bag.reduce(
      (total, item) => total + Math.round(item.customerDiscountAmount * 100),
      0
    ) / 100;
  }

  get bagTotal(): number {
    return Math.round((this.bagSubtotal - this.bagCustomerDiscount + this.bagTax) * 100) / 100;
  }

  /** What the applied voucher pays toward this cart. */
  get voucherCovered(): number {
    return this.appliedVoucherId ? Math.min(this.appliedVoucherBalance, this.bagTotal) : 0;
  }

  /** What is left for cash or card after the voucher. */
  get amountDue(): number {
    return Math.round((this.bagTotal - this.voucherCovered) * 100) / 100;
  }

  get voucherCoversTotal(): boolean {
    return Boolean(this.appliedVoucherId) && this.bag.length > 0 && this.amountDue <= 0;
  }

  get studentIdBlocksPayment(): boolean {
    return this.isStudent && this.studentIdInput.trim() !== this.appliedStudentId;
  }

  get changeDue(): number {
    return Math.max(0, Number(this.cashReceived ?? 0) - this.amountDue);
  }

  get projectedCashDrawerBalance(): number {
    if (!this.cashDrawer || this.cashReceived === null) {
      return 0;
    }
    return Math.max(0, Number(this.cashDrawer.balance) + Number(this.cashReceived) - this.changeDue);
  }

  get showStudentLowChangeWarning(): boolean {
    return this.isStudent &&
      Boolean(this.appliedStudentId) &&
      Boolean(this.staffAuthorization) &&
      this.paymentMethod === 'cash' &&
      this.cashReceived !== null &&
      this.cashReceived >= this.amountDue &&
      this.cashDrawer !== null &&
      this.projectedCashDrawerBalance < Number(this.cashDrawer.low_change_threshold);
  }

  get cardExpiryIsValid(): boolean {
    if (!this.cardExpiryMonth || !this.cardExpiryYear) {
      return false;
    }

    return !this.cardExpiryIsPast;
  }

  get cardExpiryIsPast(): boolean {
    if (!this.cardExpiryMonth || !this.cardExpiryYear) {
      return false;
    }

    const year = Number(this.cardExpiryYear);
    const month = Number(this.cardExpiryMonth);
    const now = new Date();
    return year < now.getFullYear() ||
      (year === now.getFullYear() && month < now.getMonth() + 1);
  }

  get cardExpiryIsPartial(): boolean {
    return Boolean(this.cardExpiryMonth) !== Boolean(this.cardExpiryYear);
  }

  get cardholderNameIsValid(): boolean {
    const name = this.cardholderName.trim();
    return name.length > 0 && !/\d/.test(name);
  }

  get cardNumberIsValid(): boolean {
    return /^\d{16}$/.test(this.cardNumber);
  }

  get cardNumberHasOnlyDigits(): boolean {
    return /^\d+$/.test(this.cardNumber);
  }

  get cardCvvIsValid(): boolean {
    return /^\d{3}$/.test(this.cardCvv);
  }

  get cardCvvHasOnlyDigits(): boolean {
    return /^\d+$/.test(this.cardCvv);
  }

  onCoverLoaded(book: Book, event: Event): void {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.naturalWidth <= 1) {
      book.coverFailed = true;
    }
  }

  get canCompleteSale(): boolean {
    return this.canCheckout && this.bag.length > 0 &&
      !this.cartLoading &&
      !this.studentIdBlocksPayment &&
      (this.voucherCoversTotal ||
        (this.paymentMethod === 'card'
          ? this.cardholderNameIsValid &&
            this.cardNumberIsValid &&
            this.cardExpiryIsValid &&
            this.cardCvvIsValid
          : this.cashReceived !== null && Number(this.cashReceived) >= this.amountDue));
  }

  getItemDiscountAmount(item: BagItem): number {
    return this.discountAmountCents(item) / 100;
  }

  hasCategoryDiscount(book: Book): boolean {
    const discount = this.categoryDiscountsById.get(book.categoryId);
    return Boolean(discount && discount.discount_type !== 'none');
  }

  isApparel(book: Book): boolean {
    return book.category.toLowerCase() === 'apparel';
  }

  selectedVariantId(book: Book): number | null {
    return this.selectedVariantIds[book.id] ?? null;
  }

  hasAvailableVariants(book: Book): boolean {
    return book.variants.some(variant => variant.quantity > 0);
  }

  isVariantAvailable(book: Book): boolean {
    if (!this.isApparel(book)) {
      return book.quantity > 0;
    }

    const variantId = this.selectedVariantId(book);
    return variantId !== null &&
      book.variants.some(variant => variant.variant_id === variantId && variant.quantity > 0);
  }

  categoryDiscountDescription(book: Book): string {
    const discount = this.categoryDiscountsById.get(book.categoryId);
    if (!discount || discount.discount_type === 'none') {
      return '';
    }

    return discount.discount_type === 'percent'
      ? `${Number(discount.discount_value)}% off`
      : `$${Number(discount.discount_value).toFixed(2)} off`;
  }

  getItemDiscountedSubtotal(item: BagItem): number {
    return this.discountedLineSubtotalCents(item) / 100;
  }

  isItemDiscountCapped(item: BagItem): boolean {
    return this.discountAmountCents(item) === this.originalLineSubtotalCents(item);
  }

  selectPaymentMethod(method: 'cash' | 'card'): void {
    this.paymentMethod = method;
    this.checkoutMessage = '';
    if (method === 'card') {
      this.cardCvvFocused = false;
      this.showCardDialog = true;
      return;
    }

    this.showCardDialog = false;
    this.clearCardDetails();
  }

  onStudentIdChange(): void {
    this.studentIdError = '';
    if (!this.studentIdInput.trim() && this.appliedStudentId) {
      this.loadCart('');
    }
  }

  applyStudentId(): void {
    if (this.isStudent) {
      this.studentIdError = '';
      if (!this.staffAuthorization) {
        this.requestStaffVerification('student-id');
        return;
      }
      this.loadCart(this.studentIdInput.trim());
    }
  }

  removeStudentId(): void {
    this.studentIdInput = '';
    this.studentIdError = '';
    this.loadCart('');
  }

  trackBagItem(_index: number, item: BagItem): number {
    return item.cartItemId;
  }

  onEmployeeDiscountChange(): void {
    if (this.useEmployeeDiscount && !this.staffAuthorization) {
      this.useEmployeeDiscount = false;
      this.requestStaffVerification('employee-discount');
      return;
    }
    this.loadCart();
  }

  requestStaffVerification(
    action: 'student-id' | 'employee-discount' | 'checkout' | 'remove-cart-item' | 'change-item-price',
    cartItemId: number | null = null
  ): void {
    this.pendingStaffAction = action;
    this.pendingCartItemId = action === 'remove-cart-item' || action === 'change-item-price'
      ? cartItemId
      : null;
    this.staffIdInput = '';
    this.staffPinInput = '';
    this.staffPinError = '';
    this.showStaffPinDialog = true;
  }

  get isStaffRemovalVerificationPending(): boolean {
    return this.pendingStaffAction === 'remove-cart-item';
  }

  get isStaffPriceChangeVerificationPending(): boolean {
    return this.pendingStaffAction === 'change-item-price';
  }

  beginStaffPriceChange(item: BagItem): void {
    this.staffItemPriceDraft = item.book.price;
    this.staffItemPriceReason = '';
    this.requestStaffVerification('change-item-price', item.cartItemId);
  }

  cancelStaffVerification(): void {
    if (this.staffPinSubmitting) {
      return;
    }
    this.showStaffPinDialog = false;
    this.pendingStaffAction = null;
    this.pendingCartItemId = null;
    this.staffPinInput = '';
  }

  submitStaffPin(): void {
    const staffId = this.staffIdInput.trim();
    const pin = this.staffPinInput;
    if (this.isStaffPriceChangeVerificationPending) {
      const newPrice = Number(this.staffItemPriceDraft);
      if (this.staffItemPriceDraft === null ||
          !Number.isFinite(newPrice) ||
          newPrice < 0 ||
          newPrice > 999.99 ||
          Math.round(newPrice * 100) !== newPrice * 100 ||
          !this.staffItemPriceReason.trim()) {
        this.staffPinError = 'Enter a valid new price and a reason for the change.';
        return;
      }
    }
    if (!/^[1-9]\d*$/.test(staffId) ||
        !Number.isSafeInteger(Number(staffId)) ||
        !/^\d{4,12}$/.test(pin)) {
      this.staffPinError = 'Enter a valid staff ID and a PIN of 4 to 12 digits.';
      return;
    }

    this.staffPinSubmitting = true;
    this.staffPinError = '';
    this.storeApi.verifyStaffPin(Number(staffId), pin).subscribe({
      next: response => {
        const action = this.pendingStaffAction;
        const cartItemId = this.pendingCartItemId;
        const newPrice = this.staffItemPriceDraft;
        const reason = this.staffItemPriceReason.trim();
        this.staffAuthorization = response.staff_authorization;
        this.staffPinSubmitting = false;
        this.showStaffPinDialog = false;
        this.pendingStaffAction = null;
        this.pendingCartItemId = null;
        this.staffPinInput = '';

        if (action === 'student-id') {
          this.loadCashDrawer(response.staff_authorization);
          this.loadCart(this.studentIdInput.trim());
        } else if (action === 'employee-discount') {
          this.useEmployeeDiscount = true;
          this.loadCart();
        } else if (action === 'checkout') {
          this.completeSale();
        } else if (action === 'remove-cart-item' && cartItemId !== null) {
          this.removeStudentCartItem(cartItemId, response.staff_authorization);
        } else if (action === 'change-item-price' && cartItemId !== null && newPrice !== null) {
          this.changeStudentCartItemPrice(
            cartItemId,
            newPrice,
            reason,
            response.staff_authorization
          );
        }
      },
      error: error => {
        this.staffPinSubmitting = false;
        this.staffPinInput = '';
        this.staffPinError = this.getApiError(error, 'Invalid staff ID or PIN.');
      }
    });
  }

  private resetDiscountSelection(): void {
    this.studentIdInput = '';
    this.appliedStudentId = '';
    this.studentIdError = '';
    this.studentDiscountNotApplicable = false;
    this.appliedVoucherId = '';
    this.appliedVoucherBalance = 0;
    this.useEmployeeDiscount = false;
    this.staffAuthorization = null;
  }

  paymentMethodLabel(method: PaymentMethod): string {
    return { cash: 'Cash', card: 'Card (demo)', voucher: 'Voucher' }[method];
  }

  closeCardDialog(): void {
    if (this.processingPayment) {
      return;
    }

    this.showCardDialog = false;
    this.clearCardDetails();
    this.checkoutMessage = '';
  }

  addByItemCode(): void {
    if (!this.isStudent) {
      return;
    }

    const query = this.itemCodeQuery.trim();
    const normalizedQuery = query.toLowerCase();
    const matches = this.matchingItemCodes;
    const book =
      this.books.find(item => item.itemCode.toLowerCase() === normalizedQuery) ??
      this.books.find(item => item.title.toLowerCase() === normalizedQuery) ??
      (matches.length === 1 ? matches[0] : undefined);

    if (!book) {
      if (!query) {
        this.itemCodeMessage = 'Enter an item name or code.';
      } else if (matches.length > 1) {
        this.itemCodeMessage = 'Several items match. Pick one from the list.';
      } else {
        this.itemCodeMessage = `No item found for "${query}".`;
      }
      return;
    }

    if (this.isApparel(book)) {
      this.selectedCategory = book.category;
      this.itemCodeMessage = `Choose a size and color for ${book.title} from its item card.`;
      return;
    }

    this.addToBag(book);
    this.itemCodeMessage = `Adding ${book.title} to your cart...`;
    this.itemCodeQuery = '';
  }

  selectItemCode(book: Book): void {
    if (!this.isStudent) {
      return;
    }

    this.itemCodeQuery = book.itemCode;
    this.itemCodeMessage = '';
    this.itemCodeSuggestionSelected = true;
    this.activeItemCodeIndex = -1;
  }

  onItemCodeQueryChange(): void {
    this.itemCodeSuggestionSelected = false;
    this.activeItemCodeIndex = -1;
  }

  handleItemCodeKeydown(event: KeyboardEvent): void {
    const suggestions = this.matchingItemCodes;

    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      this.activeItemCodeIndex = (this.activeItemCodeIndex + 1) % suggestions.length;
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      this.activeItemCodeIndex = this.activeItemCodeIndex <= 0 ? suggestions.length - 1 : this.activeItemCodeIndex - 1;
    } else if (event.key === 'Enter' && this.activeItemCodeIndex >= 0 && suggestions[this.activeItemCodeIndex]) {
      event.preventDefault();
      this.selectItemCode(suggestions[this.activeItemCodeIndex]);
    } else if (event.key === 'Escape') {
      this.activeItemCodeIndex = -1;
    }
  }

  addToBag(book: Book, variantId = this.selectedVariantId(book)): void {
    if (this.isApparel(book) && variantId === null) {
      this.bagMessage = `Choose a size and color for ${book.title}.`;
      return;
    }

    if (this.isApparel(book)) {
      const variant = book.variants.find(item => item.variant_id === variantId);
      if (!variant || variant.quantity < 1) {
        this.selectedVariantIds[book.id] = null;
        this.bagMessage = `That size and color is out of stock for ${book.title}. Choose an available combination.`;
        return;
      }
    }

    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.bagMessage = 'Use a numeric Django user ID to save items to your cart.';
      if (this.isStudent) {
        this.itemCodeMessage = this.bagMessage;
      }
      return;
    }

    this.storeApi.addCartItem(userId, book.id, 1, variantId ?? undefined).subscribe({
      next: () => {
        this.loadCart();
        this.bagMessage = `${book.title} added to your bag.`;
        if (this.isStudent) {
          this.itemCodeMessage = `${book.title} added to your cart.`;
        }
        this.checkoutMessage = '';
      },
      error: error => {
        const message = this.getApiError(error, 'Could not add this item to your cart.');
        this.bagMessage = message;
        if (this.isStudent) {
          this.itemCodeMessage = message;
        }
      }
    });
  }

  courseBundleBooks(bundle: ApiCourseSupplyBundle): Book[] {
    return bundle.items
      .map(itemId => this.books.find(book => book.id === itemId))
      .filter((book): book is Book => book !== undefined);
  }

  isCourseBundleItemSelected(itemId: number): boolean {
    return this.courseBundleDraftItemIds.includes(itemId);
  }

  toggleCourseBundleItem(itemId: number, event: Event): void {
    const target = event.target;
    if (!this.isManager || this.courseBundleSaving || !(target instanceof HTMLInputElement)) {
      return;
    }

    this.courseBundleDraftItemIds = target.checked
      ? [...new Set([...this.courseBundleDraftItemIds, itemId])]
      : this.courseBundleDraftItemIds.filter(id => id !== itemId);
    this.courseBundleError = '';
  }

  editCourseBundle(bundle: ApiCourseSupplyBundle): void {
    if (!this.isManager || this.courseBundleSaving) {
      return;
    }

    this.editingCourseBundleId = bundle.id;
    this.courseBundleDraftName = bundle.name;
    this.courseBundleDraftNumber = bundle.course_number ?? '';
    this.courseBundleDraftItemIds = [...bundle.items];
    this.courseBundleError = '';
    this.courseBundleMessage = '';
  }

  cancelCourseBundleEdit(): void {
    if (this.courseBundleSaving) {
      return;
    }

    this.editingCourseBundleId = null;
    this.courseBundleDraftName = '';
    this.courseBundleDraftNumber = '';
    this.courseBundleDraftItemIds = [];
    this.courseBundleError = '';
  }

  saveCourseBundle(): void {
    if (!this.isManager || this.courseBundleSaving) {
      return;
    }

    const courseNumber = this.courseBundleDraftNumber.trim();
    if (!courseNumber) {
      this.courseBundleError = 'Enter a course number.';
      return;
    }
    const name = this.courseBundleDraftName.trim();
    const itemIds = [...new Set(this.courseBundleDraftItemIds)];
    if (!name) {
      this.courseBundleError = 'Enter a name for this bundle.';
      return;
    }
    if (itemIds.length === 0) {
      this.courseBundleError = 'Select at least one catalog item.';
      return;
    }

    this.courseBundleSaving = true;
    this.courseBundleError = '';
    this.courseBundleMessage = '';
    const request = this.editingCourseBundleId === null
      ? this.storeApi.createCourseSupplyBundle(name, itemIds, courseNumber)
      : this.storeApi.updateCourseSupplyBundle(this.editingCourseBundleId, name, itemIds, courseNumber);
    request.subscribe({
      next: bundle => {
        this.courseSupplyBundles = [
          ...this.courseSupplyBundles.filter(existing => existing.id !== bundle.id),
          bundle
        ].sort((a, b) => a.name.localeCompare(b.name));
        this.courseBundleSaving = false;
        this.cancelCourseBundleEdit();
        this.courseBundleMessage = `Bundle "${bundle.name}" saved.`;
        this.lookupCourse(this.courseNumberQuery);
      },
      error: error => {
        this.courseBundleError = this.getApiError(error, 'Could not save this course supply bundle.');
        this.courseBundleSaving = false;
      }
    });
  }

  deleteCourseBundle(bundle: ApiCourseSupplyBundle): void {
    if (!this.isManager || this.courseBundleSaving) {
      return;
    }
    if (!window.confirm(`Delete the "${bundle.name}" bundle?`)) {
      return;
    }

    this.courseBundleSaving = true;
    this.courseBundleError = '';
    this.courseBundleMessage = '';
    this.storeApi.deleteCourseSupplyBundle(bundle.id).subscribe({
      next: () => {
        this.courseSupplyBundles = this.courseSupplyBundles.filter(
          existing => existing.id !== bundle.id
        );
        this.courseBundleSaving = false;
        if (this.editingCourseBundleId === bundle.id) {
          this.cancelCourseBundleEdit();
        }
        this.courseBundleMessage = `Bundle "${bundle.name}" deleted.`;
        this.lookupCourse(this.courseNumberQuery);
      },
      error: error => {
        this.courseBundleError = this.getApiError(error, 'Could not delete this bundle.');
        this.courseBundleSaving = false;
      }
    });
  }

  addCourseBundleToBag(bundle: ApiCourseSupplyBundle): void {
    if (this.courseBundleAddingId !== null) {
      return;
    }
    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.bagMessage = 'Sign in to add a course supply bundle to your bag.';
      return;
    }

    const books = this.courseBundleBooks(bundle);
    const missingIds = bundle.items.filter(
      itemId => !books.some(book => book.id === itemId)
    );
    this.courseBundleAddingId = bundle.id;
    this.courseBundleMessage = '';
    from(books).pipe(
      concatMap(book => {
        if (book.quantity < 1) {
          return of({ book, added: false, reason: 'Out of stock.' });
        }
        return this.storeApi.addCartItem(userId, book.id).pipe(
          map(() => ({ book, added: true, reason: '' })),
          catchError(error => of({
            book,
            added: false,
            reason: this.getApiError(error, 'Could not add this item.')
          }))
        );
      }),
      toArray()
    ).subscribe(results => {
      this.courseBundleAddingId = null;
      this.loadCart();
      this.showBag = true;
      const addedCount = results.filter(result => result.added).length;
      const unavailable = results
        .filter(result => !result.added)
        .map(result => `${result.book.title}: ${result.reason}`);
      if (missingIds.length) {
        unavailable.push(`${missingIds.length} catalog ${missingIds.length === 1 ? 'item is' : 'items are'} no longer available.`);
      }
      const addedMessage = addedCount
        ? `Added ${addedCount} ${addedCount === 1 ? 'item' : 'items'} from "${bundle.name}".`
        : `No items from "${bundle.name}" were added.`;
      this.courseBundleMessage = unavailable.length
        ? `${addedMessage} Not added: ${unavailable.join(' ')}`
        : addedMessage;
      this.bagMessage = this.courseBundleMessage;
    });
  }

  changeQuantity(item: BagItem, change: number): void {
    const userId = this.authService.currentUserId;
    const quantity = item.quantity + change;
    if (userId === null) {
      this.checkoutMessage = 'Use a numeric Django user ID to update your cart.';
      return;
    }

    if (quantity < 1) {
      this.removeFromBag(item);
      return;
    }

    this.storeApi.updateCartItem(userId, item.cartItemId, quantity).subscribe({
      next: () => {
        this.loadCart();
        this.checkoutMessage = '';
      },
      error: error => this.checkoutMessage = this.getApiError(error, 'Could not update your cart.')
    });
  }

  removeFromBag(item: BagItem): void {
    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.checkoutMessage = 'Use a numeric Django user ID to update your cart.';
      return;
    }

    if (this.isStudent) {
      if (!this.staffAuthorization) {
        this.requestStaffVerification('remove-cart-item', item.cartItemId);
        return;
      }
      this.removeStudentCartItem(item.cartItemId, this.staffAuthorization);
      return;
    }

    this.storeApi.removeCartItem(userId, item.cartItemId).subscribe({
      next: () => {
        this.loadCart();
        this.checkoutMessage = '';
      },
      error: error => this.checkoutMessage = this.getApiError(error, 'Could not remove this item.')
    });
  }

  private removeStudentCartItem(cartItemId: number, staffAuthorization: string): void {
    const userId = this.authService.currentUserId;
    if (userId === null || this.staffCartItemRemovalLoading) {
      return;
    }

    this.staffCartItemRemovalLoading = true;
    this.storeApi.removeCartItemAsStaff(userId, cartItemId, staffAuthorization).subscribe({
      next: removal => {
        this.staffCartItemRemovalLoading = false;
        this.checkoutMessage = this.staffCartItemRemovalMessage(removal);
        this.loadCart();
      },
      error: error => {
        this.staffCartItemRemovalLoading = false;
        if (error instanceof HttpErrorResponse && error.status === 403) {
          this.staffAuthorization = null;
          this.requestStaffVerification('remove-cart-item', cartItemId);
          return;
        }
        this.checkoutMessage = this.getApiError(error, 'Could not remove this item as staff.');
      }
    });
  }

  private staffCartItemRemovalMessage(removal: ApiStaffCartItemRemoval): string {
    const removedAt = new Date(removal.removed_at).toLocaleString();
    return `Removed ${removal.item_name} (quantity ${removal.quantity_removed}) by staff ID ${removal.staff_id} at ${removedAt}.`;
  }

  private changeStudentCartItemPrice(
    cartItemId: number,
    newPrice: number,
    reason: string,
    staffAuthorization: string
  ): void {
    const userId = this.authService.currentUserId;
    if (userId === null || this.staffItemPriceChangeLoading) {
      return;
    }

    this.staffItemPriceChangeLoading = true;
    this.storeApi.changeCartItemPriceAsStaff(
      userId,
      cartItemId,
      newPrice,
      reason,
      staffAuthorization
    ).subscribe({
      next: change => {
        this.staffItemPriceChangeLoading = false;
        this.checkoutMessage = this.staffCartItemPriceChangeMessage(change);
        this.staffItemPriceDraft = null;
        this.staffItemPriceReason = '';
        this.loadCart();
        this.loadCatalog();
      },
      error: error => {
        this.staffItemPriceChangeLoading = false;
        if (error instanceof HttpErrorResponse && error.status === 403) {
          this.staffAuthorization = null;
          this.staffItemPriceDraft = newPrice;
          this.staffItemPriceReason = reason;
          this.requestStaffVerification('change-item-price', cartItemId);
          return;
        }
        this.checkoutMessage = this.getApiError(error, 'Could not change this item price.');
      }
    });
  }

  private staffCartItemPriceChangeMessage(change: ApiStaffCartItemPriceChange): string {
    return `Updated ${change.item_name} from ${Number(change.original_price).toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD'
    })} to ${Number(change.new_price).toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD'
    })} by staff ID ${change.staff_id}. Reason: ${change.reason}`;
  }

  cancelTransaction(): void {
    if (!this.canCheckout || this.processingPayment || this.cancellingTransaction) {
      return;
    }

    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.checkoutMessage = 'Use a numeric Django user ID to cancel your transaction.';
      return;
    }

    this.cancellingTransaction = true;
    this.checkoutMessage = '';
    this.storeApi.clearCart(userId).subscribe({
      next: () => {
        this.bag = [];
        this.resetDiscountSelection();
        this.cashReceived = null;
        this.paymentMethod = 'cash';
        this.clearCardDetails();
        this.showCardDialog = false;
        this.showBag = false;
        this.itemCodeQuery = '';
        this.itemCodeMessage = '';
        this.bagMessage = 'Transaction canceled. Cart cleared; inventory was not changed.';
        this.loadCart();
        this.cancellingTransaction = false;
      },
      error: error => {
        this.checkoutMessage = this.getApiError(error, 'Could not cancel the transaction. Your cart has not been changed.');
        this.cancellingTransaction = false;
      }
    });
  }

  completeSale(): void {
    if (!this.canCompleteSale || this.processingPayment || this.cancellingTransaction) {
      return;
    }

    if (this.checkoutNeedsStaffVerification && !this.staffAuthorization) {
      this.requestStaffVerification('checkout');
      return;
    }

    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.checkoutMessage = 'Use a numeric Django user ID to complete this demo checkout.';
      return;
    }

    const paymentMethod: PaymentMethod = this.voucherCoversTotal ? 'voucher' : this.paymentMethod;
    if (paymentMethod === 'card' && this.cardNumber.replace(/[\s-]/g, '').endsWith('0000')) {
      this.clearCardDetails();
      this.checkoutMessage = 'Card declined in demo. Your cart has not been changed and no charge was made.';
      return;
    }

    const payload: CheckoutPayload = {
      ...this.discountRequest(this.appliedStudentId),
      payment_method: paymentMethod,
      ...(paymentMethod === 'cash'
        ? { cash_received: Number(this.cashReceived).toFixed(2) }
        : {})
    };
    this.clearCardDetails();
    this.processingPayment = true;
    this.checkoutMessage = '';
    this.storeApi.checkout(userId, payload, this.staffAuthorization).subscribe({
      next: receipt => this.finishSale(receipt),
      error: error => {
        this.processingPayment = false;
        if (error instanceof HttpErrorResponse &&
            error.status === 403 &&
            this.checkoutNeedsStaffVerification) {
          this.staffAuthorization = null;
          this.requestStaffVerification('checkout');
          return;
        }
        this.checkoutMessage = this.getApiError(error, 'Could not complete the payment. Your cart has not been changed.');
      }
    });
  }

  private get checkoutNeedsStaffVerification(): boolean {
    return Boolean(this.appliedStudentId) ||
      (this.isManager && this.useEmployeeDiscount) ||
      this.isOperator;
  }

  private finishSale(receipt: ApiSaleReceipt): void {
    this.receipt = this.toSaleReceipt(receipt);
    const staffAuthorization = this.staffAuthorization;
    const wasStudentOverride = this.isStudent && Boolean(this.appliedStudentId);

    this.bag = [];
    this.resetDiscountSelection();
    this.cashReceived = null;
    this.clearCardDetails();
    this.showCardDialog = false;
    this.paymentMethod = 'cash';
    this.processingPayment = false;
    this.showBag = false;
    this.showReceipt = true;
    if (
      receipt.payment_method === 'cash' &&
      ((this.isManager || this.isOperator) || wasStudentOverride)
    ) {
      this.loadCashDrawer(staffAuthorization);
    }
    this.loadCatalog();
  }

  private toSaleReceipt(receipt: ApiSaleReceipt): SaleReceipt {
    return {
      number: receipt.receipt_number,
      issuedAt: new Date(receipt.issued_at).toLocaleString(),
      items: receipt.items.map(item => ({
        title: item.variant_size
          ? `${item.item_name} — ${item.variant_size}, ${item.variant_color}`
          : item.item_name,
        itemCode: item.item_code,
        quantity: item.quantity,
        unitPrice: Number(item.unit_price),
        discountType: item.discount_type,
        discountValue: Number(item.discount_value),
        discountAmount: Number(item.discount_amount) + Number(item.customer_discount_amount),
        lineTotal: Number(item.line_total),
        taxAmount: Number(item.tax_amount),
        totalWithTax: Number(item.line_total) + Number(item.tax_amount)
      })),
      subtotal: Number(receipt.subtotal),
      discountTotal: Number(receipt.discount_total),
      customerDiscountLabel: this.customerDiscountLabel(
        receipt.customer_discount_type,
        receipt.customer_discount_percent
      ),
      customerDiscountAmount: Number(receipt.customer_discount_amount),
      taxAmount: Number(receipt.tax_amount),
      total: Number(receipt.total),
      voucherCode: receipt.voucher_code ?? '',
      voucherAmount: Number(receipt.voucher_amount ?? 0),
      paymentMethod: receipt.payment_method,
      ...(receipt.cash_received !== null
        ? { cashReceived: Number(receipt.cash_received), changeDue: Number(receipt.change_due) }
        : {})
    };
  }

  openSalesHistory(): void {
    if (!this.isManager || this.salesHistoryLoading) {
      return;
    }

    this.closeDailySalesReport();
    this.showSalesHistory = true;
    this.salesHistoryLoading = true;
    this.salesHistoryError = '';
    this.storeApi.getSales().subscribe({
      next: sales => {
        this.salesHistory = sales.map(sale => this.toSaleReceipt(sale));
        this.salesHistoryLoading = false;
      },
      error: error => {
        this.salesHistoryError = this.getApiError(error, 'Could not load sales history.');
        this.salesHistoryLoading = false;
      }
    });
  }

  closeSalesHistory(): void {
    this.showSalesHistory = false;
    this.salesSearch = '';
  }

  openDailySalesReport(): void {
    if (!this.isManager) {
      return;
    }

    this.closeSalesHistory();
    this.showDailySalesReport = true;
    this.dailySalesReportDate = this.localDateInputValue(new Date());
    this.loadDailySalesReport();
  }

  loadDailySalesReport(): void {
    if (!this.isManager || this.dailySalesReportLoading || !this.dailySalesReportDate) {
      return;
    }

    this.dailySalesReportLoading = true;
    this.dailySalesReportError = '';
    this.storeApi.getDailySalesReport(this.dailySalesReportDate).subscribe({
      next: report => {
        this.dailySalesReport = report;
        this.dailySalesReceipts = report.receipts.map(receipt => this.toSaleReceipt(receipt));
        this.dailySalesReportLoading = false;
      },
      error: error => {
        this.dailySalesReportError = this.getApiError(error, 'Could not load the daily sales report.');
        this.dailySalesReportLoading = false;
      }
    });
  }

  closeDailySalesReport(): void {
    this.showDailySalesReport = false;
  }

  openBestSellingItemsReport(): void {
    if (!this.isManager) {
      return;
    }

    this.closeSalesHistory();
    this.closeDailySalesReport();
    this.showBestSellingItemsReport = true;
    this.bestSellingStartDate = this.localDateInputValue(new Date());
    this.bestSellingEndDate = this.localDateInputValue(new Date());
    this.loadBestSellingItemsReport();
  }

  loadBestSellingItemsReport(): void {
    if (!this.isManager || this.bestSellingItemsReportLoading ||
        !this.bestSellingStartDate || !this.bestSellingEndDate) {
      return;
    }
    if (this.bestSellingStartDate > this.bestSellingEndDate) {
      this.bestSellingItemsReportError = 'End date must be on or after start date.';
      this.bestSellingItemsReport = null;
      return;
    }

    this.bestSellingItemsReportLoading = true;
    this.bestSellingItemsReportError = '';
    this.storeApi.getBestSellingItemsReport(this.bestSellingStartDate, this.bestSellingEndDate).subscribe({
      next: report => {
        this.bestSellingItemsReport = report;
        this.bestSellingItemsReportLoading = false;
      },
      error: error => {
        this.bestSellingItemsReportError = this.getApiError(error, 'Could not load best-selling items.');
        this.bestSellingItemsReportLoading = false;
      }
    });
  }

  closeBestSellingItemsReport(): void {
    this.showBestSellingItemsReport = false;
  }

  private localDateInputValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  closeReceipt(): void {
    this.showReceipt = false;
    this.receipt = null;
  }

  private clearCardDetails(): void {
    this.cardholderName = '';
    this.cardNumber = '';
    this.cardExpiryMonth = '';
    this.cardExpiryYear = '';
    this.cardCvv = '';
    this.cardCvvFocused = false;
  }

  openBookEditor(book?: Book): void {
    if (!this.isManager) {
      return;
    }

    this.editingBookId = book?.id ?? null;
    this.bookDraft = book ? {
      title: book.title,
      author: book.author,
      category: book.category,
      itemCode: book.itemCode,
      price: book.price,
      quantity: book.quantity,
      isbn: book.isbn,
      badge: book.badge,
      taxExempt: book.taxExempt,
      studentDiscountExempt: book.studentDiscountExempt
    } : this.createBookDraft();
    this.editorError = '';
    this.showBookEditor = true;
  }

  saveBook(): void {
    if (!this.isManager || !this.bookDraft.title.trim() || this.bookDraft.category === 'All items') {
      return;
    }

    const category = this.categories.find(item => item === this.bookDraft.category);
    if (!category) {
      this.editorError = 'Choose a category from the list.';
      return;
    }

    const categoryId = this.categoryIds.get(category);
    if (categoryId === undefined) {
      this.editorError = 'The selected category is not available. Reload and try again.';
      return;
    }

    const payload: ItemPayload = {
      item: this.bookDraft.title.trim(),
      item_quantity: category === 'Apparel' && this.editingBookId === null
        ? 0
        : Number(this.bookDraft.quantity),
      item_price: Number(this.bookDraft.price),
      author: this.bookDraft.author.trim(),
      item_code: this.bookDraft.itemCode.trim(),
      isbn: this.bookDraft.isbn.trim(),
      badge: this.bookDraft.badge.trim(),
      category: categoryId
    };
    // Only send exemptions the manager changed: anything sent becomes the item's own choice.
    const original = this.books.find(book => book.id === this.editingBookId);
    if (!original || this.bookDraft.taxExempt !== original.taxExempt) {
      payload.tax_exempt = this.bookDraft.taxExempt;
    }
    if (!original || this.bookDraft.studentDiscountExempt !== original.studentDiscountExempt) {
      payload.student_discount_exempt = this.bookDraft.studentDiscountExempt;
    }

    const request = this.editingBookId === null
      ? this.storeApi.createItem(payload)
      : this.storeApi.updateItem(this.editingBookId, payload);
    const editedBookId = this.editingBookId;
    request.subscribe({
      next: () => {
        if (editedBookId !== null) {
          this.pendingItemSettings.delete(editedBookId);
        }
        this.closeBookEditor();
        this.loadCatalog();
      },
      error: error => this.editorError = this.getApiError(error, 'Could not save this item.')
    });
  }

  removeBook(book: Book): void {
    if (!this.isManager) {
      return;
    }

    this.storeApi.deleteItem(book.id).subscribe({
      next: () => {
        this.pendingItemSettings.delete(book.id);
        this.loadCatalog();
      },
      error: error => this.apiError = this.getApiError(error, 'Could not remove this item.')
    });
  }

  openVariantManager(book: Book): void {
    if (!this.isManager || !this.isApparel(book)) {
      return;
    }

    this.managedVariantBook = book;
    this.variantDrafts = Object.fromEntries(book.variants.map(variant => [
      variant.variant_id,
      {
        size: variant.size,
        color: variant.color,
        quantity: variant.quantity
      }
    ]));
    this.newVariantDraft = this.createVariantDraft();
    this.variantError = '';
    this.showVariantManager = true;
  }

  closeVariantManager(): void {
    this.showVariantManager = false;
    this.managedVariantBook = null;
    this.variantDrafts = {};
    this.variantError = '';
  }

  createVariant(): void {
    const book = this.managedVariantBook;
    if (!this.isManager || !book || this.variantSaving || !this.isVariantDraftValid(this.newVariantDraft)) {
      this.variantError = 'Choose a size, enter a color, and use a whole-number stock quantity.';
      return;
    }

    this.variantSaving = true;
    this.variantError = '';
    this.storeApi.createItemVariant(book.id, this.toVariantPayload(this.newVariantDraft)).subscribe({
      next: variant => {
        book.variants = [...book.variants, variant];
        book.quantity += variant.quantity;
        this.variantDrafts[variant.variant_id] = {
          size: variant.size,
          color: variant.color,
          quantity: variant.quantity
        };
        this.newVariantDraft = this.createVariantDraft();
        this.variantSaving = false;
        this.loadCatalog();
      },
      error: error => {
        this.variantError = this.getApiError(error, 'Could not add this size and color.');
        this.variantSaving = false;
      }
    });
  }

  saveVariant(variant: ApiItemVariant): void {
    const book = this.managedVariantBook;
    const draft = this.variantDrafts[variant.variant_id];
    if (!this.isManager || !book || !draft || this.variantSaving) {
      return;
    }
    if (!this.isVariantDraftValid(draft)) {
      this.variantError = 'Choose a size, enter a color, and use a whole-number stock quantity.';
      return;
    }

    this.variantSaving = true;
    this.variantError = '';
    this.storeApi.updateItemVariant(
      book.id,
      variant.variant_id,
      this.toVariantPayload(draft)
    ).subscribe({
      next: updated => {
        const previousQuantity = variant.quantity;
        Object.assign(variant, updated);
        book.quantity += updated.quantity - previousQuantity;
        this.variantDrafts[variant.variant_id] = {
          size: updated.size,
          color: updated.color,
          quantity: updated.quantity
        };
        this.variantSaving = false;
        this.loadCatalog();
      },
      error: error => {
        this.variantError = this.getApiError(error, 'Could not save this size and color.');
        this.variantSaving = false;
      }
    });
  }

  deleteVariant(variant: ApiItemVariant): void {
    const book = this.managedVariantBook;
    if (!this.isManager || !book || this.variantSaving) {
      return;
    }

    this.variantSaving = true;
    this.variantError = '';
    this.storeApi.deleteItemVariant(book.id, variant.variant_id).subscribe({
      next: () => {
        book.variants = book.variants.filter(item => item.variant_id !== variant.variant_id);
        book.quantity -= variant.quantity;
        delete this.variantDrafts[variant.variant_id];
        this.variantSaving = false;
        this.loadCatalog();
      },
      error: error => {
        this.variantError = this.getApiError(error, 'Could not remove this size and color.');
        this.variantSaving = false;
      }
    });
  }

  createCategory(): void {
    if (!this.isManager || this.creatingCategory) {
      return;
    }

    const categoryName = this.categoryDraft.trim();
    if (!categoryName) {
      this.categoryError = 'Enter a category name.';
      return;
    }

    if (this.categories.some(category => category.toLowerCase() === categoryName.toLowerCase())) {
      this.categoryError = 'A category with this name already exists.';
      return;
    }

    this.creatingCategory = true;
    this.categoryError = '';
    this.storeApi.createCategory(categoryName).subscribe({
      next: category => {
        this.applyCategory(category);
        this.categoryRecords = [...this.categoryRecords, category]
          .sort((a, b) => a.category_name.localeCompare(b.category_name));
        this.categories = ['All items', ...this.categoryRecords.map(item => item.category_name)];
        this.selectedCategory = category.category_name;
        this.categoryDraft = '';
        this.showCategoryCreator = false;
        this.creatingCategory = false;
      },
      error: error => {
        this.categoryError = this.getApiError(error, 'Could not create this category.');
        this.creatingCategory = false;
      }
    });
  }

  categoryItemCount(categoryName: string): number {
    return this.books.filter(book => book.category === categoryName).length;
  }

  deleteCategory(categoryName: string): void {
    if (!this.isManager || this.deletingCategory) {
      return;
    }

    const categoryId = this.categoryIds.get(categoryName);
    if (categoryId === undefined) {
      this.categoryError = 'The selected category is not available. Reload and try again.';
      return;
    }

    if (this.categoryItemCount(categoryName) > 0) {
      this.categoryError = `Move or remove "${categoryName}" items before deleting this category.`;
      return;
    }

    if (!window.confirm(`Delete the "${categoryName}" category? This cannot be undone.`)) {
      return;
    }

    this.deletingCategory = true;
    this.categoryError = '';
    this.storeApi.deleteCategory(categoryId).subscribe({
      next: () => {
        this.categoryIds.delete(categoryName);
        this.categoryTaxExemptById.delete(categoryId);
        this.categoryDiscountsById.delete(categoryId);
        this.pendingCategorySettings.delete(categoryId);
        delete this.categoryDiscountDrafts[categoryId];
        delete this.categoryDiscountErrors[categoryId];
        this.categoryRecords = this.categoryRecords.filter(
          category => category.category_id !== categoryId
        );
        this.categories = this.categories.filter(category => category !== categoryName);
        if (this.selectedCategory === categoryName) {
          this.selectedCategory = 'All items';
        }
        this.deletingCategory = false;
      },
      error: error => {
        this.categoryError = this.getApiError(error, 'Could not delete this category.');
        this.deletingCategory = false;
      }
    });
  }

  saveCategoryDiscount(categoryId: number): void {
    if (!this.isManager || this.categoryDiscountSavingIds.has(categoryId)) {
      return;
    }

    const draft = this.categoryDiscountDrafts[categoryId];
    if (!draft) {
      return;
    }

    if (
      !Number.isFinite(draft.value) ||
      draft.value < 0 ||
      draft.value > 99999999.99 ||
      (draft.type === 'percent' && draft.value > 100) ||
      Math.abs(draft.value * 100 - Math.round(draft.value * 100)) >= 0.00000001
    ) {
      this.categoryDiscountErrors[categoryId] =
        'Enter a non-negative discount with at most two decimal places; percent discounts must be 100% or less.';
      return;
    }

    this.categoryDiscountSavingIds.add(categoryId);
    delete this.categoryDiscountErrors[categoryId];
    this.storeApi.updateCategoryDiscount(categoryId, draft.type, draft.value).subscribe({
      next: category => {
        this.applyCategory(category);
        this.categoryDiscountSavingIds.delete(categoryId);
      },
      error: error => {
        this.categoryDiscountErrors[categoryId] =
          this.getApiError(error, 'Could not save this category discount.');
        this.categoryDiscountSavingIds.delete(categoryId);
      }
    });
  }

  closeBookEditor(): void {
    this.showBookEditor = false;
    this.editingBookId = null;
    this.bookDraft = this.createBookDraft();
    this.editorError = '';
  }

  signOut(): void {
    this.authService.signOut().subscribe({
      next: () => void this.router.navigateByUrl('/'),
      error: error => {
        this.apiError = this.getApiError(error, 'Could not sign out. Please try again.');
      }
    });
  }

  private createBookDraft(): BookDraft {
    const nextItemCode = Math.max(0, ...this.books.map(book => {
      const match = /^(?:BK|ITM)-(\d+)$/.exec(book.itemCode);
      return match ? Number(match[1]) : 0;
    })) + 1;

    return {
      title: '',
      author: '',
      category: this.categories[1] ?? '',
      itemCode: `ITM-${String(nextItemCode).padStart(4, '0')}`,
      price: 18,
      quantity: 1,
      isbn: '',
      badge: '',
      taxExempt: false,
      studentDiscountExempt: false
    };
  }

  private createVariantDraft(): VariantDraft {
    return { size: 'M', color: 'Blue', quantity: 0 };
  }

  private isVariantDraftValid(draft: VariantDraft): boolean {
    return this.apparelColors.includes(draft.color) &&
      Number.isInteger(Number(draft.quantity)) &&
      Number(draft.quantity) >= 0;
  }

  private toVariantPayload(draft: VariantDraft): ItemVariantPayload {
    return {
      size: draft.size,
      color: draft.color,
      quantity: Number(draft.quantity)
    };
  }

  private readonly categoryIds = new Map<string, number>();
  private readonly categoryTaxExemptById = new Map<number, boolean>();
  private readonly categoryDiscountsById = new Map<number, ApiCategory>();

  // The exemption the item has on its own, ignoring anything its category set.
  private itemOwnSetting(book: Book, field: keyof ExemptionSettings): boolean {
    return field === 'tax_exempt'
      ? book.taxExempt && !book.taxExemptFromCategory
      : book.studentDiscountExempt && !book.studentDiscountExemptFromCategory;
  }

  private applyItemExemptions(book: Book, item: ApiItem): void {
    book.taxExempt = item.tax_exempt;
    book.studentDiscountExempt = item.student_discount_exempt;
    book.taxExemptFromCategory = item.tax_exempt_from_category;
    book.studentDiscountExemptFromCategory = item.student_discount_exempt_from_category;
  }

  // Same rule as Category.save on the backend: items marked individually are left alone.
  private mirrorCategoryCascade(categoryId: number, field: keyof ExemptionSettings, value: boolean): void {
    for (const book of this.books) {
      if (book.categoryId !== categoryId) {
        continue;
      }
      if (field === 'tax_exempt') {
        if (value && !book.taxExempt) {
          book.taxExempt = book.taxExemptFromCategory = true;
        } else if (!value && book.taxExemptFromCategory) {
          book.taxExempt = book.taxExemptFromCategory = false;
        }
      } else if (value && !book.studentDiscountExempt) {
        book.studentDiscountExempt = book.studentDiscountExemptFromCategory = true;
      } else if (!value && book.studentDiscountExemptFromCategory) {
        book.studentDiscountExempt = book.studentDiscountExemptFromCategory = false;
      }
    }
  }

  private categorySetting(categoryId: number, field: keyof ExemptionSettings): boolean {
    return this.pendingCategorySettings.get(categoryId)?.[field] ??
      this.categoryDiscountsById.get(categoryId)?.[field] ??
      false;
  }

  private stageSetting(
    pending: Map<number, ExemptionSettings>,
    id: number,
    field: keyof ExemptionSettings,
    value: boolean,
    saved: boolean
  ): void {
    const settings = { ...pending.get(id) };
    if (value === saved) {
      delete settings[field];
    } else {
      settings[field] = value;
    }

    if (Object.keys(settings).length > 0) {
      pending.set(id, settings);
    } else {
      pending.delete(id);
    }
    this.settingsError = '';
    this.settingsSavedMessage = '';
  }

  private showSettingsSaved(): void {
    clearTimeout(this.settingsSavedTimer);
    this.settingsSavedMessage = 'Settings saved';
    this.settingsSavedTimer = setTimeout(() => this.settingsSavedMessage = '', 2500);
  }

  private applyCategory(category: ApiCategory): void {
    this.categoryIds.set(category.category_name, category.category_id);
    this.categoryTaxExemptById.set(category.category_id, category.tax_exempt);
    this.categoryDiscountsById.set(category.category_id, category);
    this.categoryDiscountDrafts[category.category_id] = {
      type: category.discount_type,
      value: Number(category.discount_value)
    };
    this.categoryRecords = this.categoryRecords.map(existing =>
      existing.category_id === category.category_id ? category : existing
    );
  }

  private loadCatalog(): void {
    this.loading = true;
    this.apiError = '';
    forkJoin({
      categories: this.storeApi.getCategories(),
      items: this.storeApi.getItems(),
      courseSupplyBundles: this.storeApi.getCourseSupplyBundles()
    }).subscribe({
      next: ({ categories, items, courseSupplyBundles }) => {
        this.categoryIds.clear();
        this.categoryTaxExemptById.clear();
        this.categoryDiscountsById.clear();
        this.categoryDiscountDrafts = {};
        this.categoryRecords = categories;
        for (const category of categories) {
          this.applyCategory(category);
        }
        this.categories = ['All items', ...categories.map(category => category.category_name)];
        this.books = items.map(item => this.toBook(item));
        this.courseSupplyBundles = courseSupplyBundles;
        this.lookupCourse(this.courseNumberQuery);
        for (const book of this.books) {
          if (
            this.selectedVariantIds[book.id] !== undefined &&
            !book.variants.some(variant => variant.variant_id === this.selectedVariantIds[book.id])
          ) {
            this.selectedVariantIds[book.id] = null;
          }
        }
        this.loading = false;
        if (this.authService.currentUserId !== null) {
          this.loadCart();
        }
      },
      error: error => {
        this.loading = false;
        this.apiError = this.getApiError(error, 'Could not load the catalog. Check that the backend is running.');
      }
    });
  }

  private toBook(item: ApiItem): Book {
    const hasBookCover = Boolean(item.isbn);
    return {
      id: item.item_id,
      title: item.item,
      author: item.author,
      category: item.category_name,
      categoryId: item.category,
      itemCode: item.item_code || `ITEM-${item.item_id}`,
      price: Number(item.item_price),
      quantity: item.item_quantity,
      isbn: item.isbn,
      coverUrl: item.cover_url || (hasBookCover ? '' : this.createProductIllustration(item)),
      coverFailed: false,
      isProductImage: !hasBookCover,
      badge: item.badge,
      taxExempt: item.tax_exempt,
      studentDiscountExempt: item.student_discount_exempt,
      taxExemptFromCategory: item.tax_exempt_from_category,
      studentDiscountExemptFromCategory: item.student_discount_exempt_from_category,
      variants: item.variants ?? []
    };
  }

  private createProductIllustration(item: ApiItem): string {
    const illustration = this.itemIllustrations[item.item] ??
      this.categoryIllustrations[item.category_name] ??
      '📦';
    const graphic = this.itemIllustrationGraphics[item.item] ??
      `<text x="300" y="380" text-anchor="middle" font-size="190" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">${illustration}</text>`;
    const title = this.escapeXml(item.item);
    const category = this.escapeXml(item.category_name.toUpperCase());
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 760">
      <rect width="600" height="760" fill="#e7eee7"/>
      <circle cx="300" cy="310" r="205" fill="#d6e3da"/>
      <circle cx="300" cy="310" r="164" fill="#f8faf6"/>
      ${graphic}
      <path d="M70 548h460" stroke="#c5d4c8" stroke-width="2"/>
      <text x="300" y="594" text-anchor="middle" fill="#52695d" font-family="Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="4">${category}</text>
      <text x="300" y="650" text-anchor="middle" fill="#19352f" font-family="Georgia, serif" font-size="30">${title}</text>
      <text x="300" y="706" text-anchor="middle" fill="#315e4a" font-family="Arial, sans-serif" font-size="12" font-weight="700" letter-spacing="3">COMMONPLACE</text>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  private escapeXml(value: string): string {
    return value.replace(/[<>&'"]/g, character => {
      const entities: Record<string, string> = {
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        "'": '&apos;',
        '"': '&quot;'
      };
      return entities[character];
    });
  }

  private discountRequest(studentId: string): CustomerDiscountRequest {
    return {
      ...(this.isStudent && studentId ? { student_id: studentId } : {}),
      ...(this.isManager ? { use_employee_discount: this.useEmployeeDiscount } : {})
    };
  }

  private customerDiscountLabel(discountType: CustomerDiscountType, percent: string): string {
    if (!discountType) {
      return '';
    }

    return `${discountType === 'student' ? 'Student' : 'Employee'} discount (${Number(percent)}%)`;
  }

  private loadCart(studentId = this.appliedStudentId): void {
    const userId = this.authService.currentUserId;
    if (userId === null) {
      this.bag = [];
      return;
    }

    const requestId = ++this.cartRequestId;
    this.cartLoading = true;
    this.storeApi.getCart(
      userId,
      this.discountRequest(studentId),
      this.staffAuthorization
    ).subscribe({
      next: cart => {
        if (requestId !== this.cartRequestId) {
          return;
        }

        this.cartLoading = false;
        this.appliedStudentId = studentId;
        this.studentIdInput = studentId;
        this.appliedStudentDiscountPercent = Number(cart.customer_discount_percent);
        this.appliedVoucherId = cart.voucher_id ?? '';
        this.appliedVoucherBalance = Number(cart.voucher_balance ?? 0);
        this.bagCustomerDiscountLabel = this.customerDiscountLabel(
          cart.customer_discount_type,
          cart.customer_discount_percent
        );
        this.studentDiscountNotApplicable = cart.customer_discount_type === 'student' &&
          cart.cart_items.length > 0 &&
          Number(cart.customer_discount_amount) === 0;
        this.bag = cart.cart_items.map((cartItem: ApiCartItem) => ({
          book: this.toBook(cartItem.item_details),
          quantity: cartItem.quantity,
          cartItemId: cartItem.id,
          variantSize: cartItem.variant_size,
          variantColor: cartItem.variant_color,
          subtotal: Number(cartItem.subtotal),
          discountAmount: Number(cartItem.discount_amount),
          customerDiscountAmount: Number(cartItem.customer_discount_amount),
          taxAmount: Number(cartItem.tax_amount)
        }));
      },
      error: error => {
        if (requestId !== this.cartRequestId) {
          return;
        }

        this.cartLoading = false;
        if (error instanceof HttpErrorResponse &&
            error.status === 403 &&
            (Boolean(studentId) || (this.isManager && this.useEmployeeDiscount))) {
          this.staffAuthorization = null;
          this.requestStaffVerification(
            studentId ? 'student-id' : 'employee-discount'
          );
          return;
        }
        if (studentId && error instanceof HttpErrorResponse && error.status === 400) {
          this.studentIdError = this.getApiError(error, 'Enter a valid student ID or voucher ID.');
          this.loadCart('');
          return;
        }

        this.bagMessage = this.getApiError(error, 'Could not load your cart.');
      }
    });
  }

  private originalLineSubtotalCents(item: BagItem): number {
    return Math.round(item.book.price * 100) * item.quantity;
  }

  private discountAmountCents(item: BagItem): number {
    return Math.round(item.discountAmount * 100);
  }

  private discountedLineSubtotalCents(item: BagItem): number {
    return Math.round(item.subtotal * 100);
  }

  private getApiError(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const errorBody = error.error;
      const detail = errorBody?.error ??
        errorBody?.detail ??
        (errorBody && typeof errorBody === 'object'
          ? Object.values(errorBody)[0]
          : undefined);
      if (typeof detail === 'string') {
        return detail;
      }
      if (Array.isArray(detail) && typeof detail[0] === 'string') {
        return detail[0];
      }
    }

    return fallback;
  }
}
