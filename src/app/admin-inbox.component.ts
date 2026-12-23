import { TooltipDirective } from './tooltip.directive';
import { OwnerApiService } from './owner-api.service';
import { EnquiryAttachment } from './enquiry-attachments';
import { Component, effect, inject, signal, PLATFORM_ID } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { InboxFilter, inboxFilter, localDateKey, matchesInboxFilter } from './inbox-workflow';
import { DataService } from './data.service';
import { ToastService } from './toast.service';
import { SubscriptionService } from './subscription.service';
import { Enquiry, ReplyIntent } from './types';
import { bookingLink, bookingOfferMailto, publicSitePath } from './enquiry-handoff';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { AiService } from './ai.service';
import { FormsModule } from '@angular/forms';
import { EncodeUriComponentPipe } from './encode-uri.pipe';
import { MatIconModule } from '@angular/material/icon';
import { BookingRequestsComponent } from './booking-requests.component';

@Component({
  selector: 'app-admin-inbox',
  standalone: true,
  imports: [TooltipDirective, DatePipe, FormsModule, EncodeUriComponentPipe, MatIconModule, RouterLink, BookingRequestsComponent],
  template: `
    <div class="h-full flex flex-col -m-4 md:-m-8">
      @if (subService.tier() === 'free' && enquiriesCount() >= 10) {
        <div class="px-8 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-3">
            <mat-icon class="text-amber-500">warning</mat-icon>
            <div>
              <p class="text-sm font-semibold text-amber-800">Inbox full — 10 enquiry limit reached</p>
              <p class="text-xs text-amber-600">New enquiries will be rejected until you upgrade.</p>
            </div>
          </div>
          <a routerLink="/pricing" class="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors">Upgrade</a>
        </div>
      }
      @if (emailAlertsOff()) {
        <div class="px-8 py-3 bg-blue-50 border-b border-blue-200 flex items-start gap-3 shrink-0" role="status">
          <mat-icon class="text-blue-700 shrink-0" aria-hidden="true">mark_email_unread</mat-icon>
          <div>
            <p class="text-sm font-semibold text-blue-900">Email alerts are off, enquiries still appear here</p>
            <p class="text-xs text-blue-800">We can't send you an email when someone enquires right now, so check this inbox regularly. Nothing is lost.</p>
          </div>
        </div>
      }
      <div class="px-8 pt-4 bg-white shrink-0"><app-booking-requests [compact]="true"></app-booking-requests></div>
      <div class="px-4 md:px-8 py-3 md:py-5 border-b border-gray-200 bg-white flex justify-between items-center gap-3 shrink-0">
        <h2 class="text-xl font-bold tracking-tight text-gray-900">Enquiries</h2>
        <div class="relative">
          <mat-icon class="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">search</mat-icon>
          <input type="search" aria-label="Search enquiries" placeholder="Search..." [ngModel]="searchQuery()" (ngModelChange)="searchQuery.set($event)" class="pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none w-40 sm:w-64 shadow-sm bg-gray-50">
        </div>
      </div>
      
      <div class="px-5 py-2.5 border-b border-gray-100 bg-white flex gap-1.5 flex-wrap shrink-0">
        @for (f of filters; track f.key) {
          <button [bfTip]="'Shows only ' + f.label.toLowerCase() + ' enquiries.'" (click)="activeFilter.set(f.key)"
            class="px-3 py-1 rounded-full text-[11px] font-bold transition-colors"
            [class.bg-blue-600]="activeFilter() === f.key" [class.text-white]="activeFilter() === f.key"
            [class.bg-gray-100]="activeFilter() !== f.key" [class.text-gray-600]="activeFilter() !== f.key"
            [class.hover:bg-gray-200]="activeFilter() !== f.key">
            {{ f.label }}
            @if (f.key !== 'all' && filterCount(f.key) > 0) {
              <span class="ml-1 opacity-70">({{ filterCount(f.key) }})</span>
            }
          </button>
        }
      </div>

      <div class="flex-1 flex flex-col md:flex-row overflow-hidden bg-[#F5F5F7]">
        <!-- List -->
        <div class="w-full md:w-80 shrink-0 border-b md:border-b-0 md:border-r border-gray-200 bg-white overflow-y-auto h-1/2 md:h-full" [class.max-md:hidden]="selectedEnquiry()">
          @if (filteredEnquiries.length === 0) {
            <div class="p-8 text-center text-gray-500">
               <p class="text-sm font-medium">No enquiries found.</p>
            </div>
          }
          <div class="divide-y divide-gray-50">
            @for (enquiry of filteredEnquiries; track enquiry.id) {
              <div class="p-5 cursor-pointer hover:bg-gray-50 transition-colors border-l-4"
                   tabindex="0"
                   (keydown.enter)="selectEnquiry(enquiry)"
                   [class.border-blue-500]="selectedEnquiry()?.id === enquiry.id"
                   [class.bg-blue-50]="selectedEnquiry()?.id === enquiry.id"
                   [class.border-transparent]="selectedEnquiry()?.id !== enquiry.id"
                   (click)="selectEnquiry(enquiry)">
                <div class="flex justify-between items-start mb-1">
                  <span class="font-bold text-gray-900">{{ enquiry.name }}</span>
                  <span class="text-[10px] font-bold text-gray-500">{{ enquiry.date | date:'shortTime' }}</span>
                </div>
                <div class="text-sm text-gray-500 truncate mb-3">{{ enquiry.serviceInterest }}</div>
                <div class="flex gap-2 items-center">
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-gray-100 text-gray-600"
                        [class.bg-blue-100]="enquiry.status === 'New'" [class.text-blue-600]="enquiry.status === 'New'"
                        [class.bg-orange-100]="enquiry.status === 'In Progress'" [class.text-orange-600]="enquiry.status === 'In Progress'"
                        [class.bg-green-100]="enquiry.status === 'Won'" [class.text-green-600]="enquiry.status === 'Won'">
                    {{ enquiry.status }}
                  </span>
                  @if (enquiry.leadScore) {
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border"
                          [class.border-red-200]="enquiry.leadScore === 'Hot'" [class.text-red-600]="enquiry.leadScore === 'Hot'" [class.bg-red-50]="enquiry.leadScore === 'Hot'"
                          [class.border-orange-200]="enquiry.leadScore === 'Warm'" [class.text-orange-600]="enquiry.leadScore === 'Warm'" [class.bg-orange-50]="enquiry.leadScore === 'Warm'"
                          [class.border-blue-200]="enquiry.leadScore === 'Cold'" [class.text-blue-600]="enquiry.leadScore === 'Cold'" [class.bg-blue-50]="enquiry.leadScore === 'Cold'">
                      {{ enquiry.leadScore }}
                    </span>
                  }
                </div>
              </div>
            }
          </div>
        </div>

        <!-- Detail View -->
        <div class="flex-1 overflow-y-auto p-3 sm:p-8" data-testid="enquiry-detail" tabindex="-1">
          @if (selectedEnquiry()) {
            <button type="button" (click)="backToList()" data-testid="back-to-enquiries" class="md:hidden mb-3 inline-flex items-center gap-1 text-sm font-bold text-blue-700"><mat-icon class="text-[18px]" aria-hidden="true">arrow_back</mat-icon> Back to enquiries</button>
          }
          @if (selectedEnquiry(); as enquiry) {
            <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-8 max-w-3xl mx-auto flex flex-col">
              <div class="flex flex-col sm:flex-row sm:justify-between items-start gap-3 mb-8 pb-6 border-b border-gray-100">
                <div class="min-w-0 max-w-full">
                  <h3 class="text-2xl font-black text-gray-900 mb-2">{{ enquiry.name }}</h3>
                  <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 font-medium">
                    <a bfTip="Opens your email app to email this customer." [href]="'mailto:' + enquiry.email" class="flex items-center gap-1 min-w-0 max-w-full break-all hover:text-blue-600 transition-colors"><mat-icon class="text-[18px]">email</mat-icon> {{ enquiry.email }}</a>
                    <a bfTip="Calls this customer (on a phone) or opens your calling app." [href]="'tel:' + enquiry.phone" class="flex items-center gap-1 whitespace-nowrap hover:text-blue-600 transition-colors"><mat-icon class="text-[18px]">phone</mat-icon> {{ enquiry.phone || 'N/A' }}</a>
                  </div>
                </div>
                <select [ngModel]="enquiry.status" (ngModelChange)="updateStatus(enquiry.id, $event)" aria-label="Enquiry status" class="shrink-0 max-w-full bg-gray-50 border border-gray-200 text-gray-700 text-xs font-bold rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2 outline-none uppercase tracking-wider">
                  @for (status of customization().rules.statuses; track status) {
                    <option [value]="status">{{ status }}</option>
                  }
                </select>
              </div>

              <section class="mb-8 flex flex-wrap items-center gap-3 bg-blue-50 border border-blue-100 rounded-xl p-4" aria-label="Next step for this enquiry" data-testid="enquiry-next-step">
                <p class="text-sm font-bold text-gray-900 mr-auto">Next step</p>
                <a routerLink="/admin/quotes" [queryParams]="{ lead: enquiry.id }" data-testid="create-quote"
                   bfTip="Starts a new quote with this customer's name, email and service filled in."
                   class="inline-flex items-center gap-1.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors">
                  <mat-icon class="text-[18px]" aria-hidden="true">request_quote</mat-icon> Create quote
                </a>
                @if (bookingOfferHref(enquiry); as href) {
                  <a [href]="href" data-testid="offer-booking"
                     bfTip="Opens your email app with a message inviting this customer to pick a time on your booking form."
                     class="inline-flex items-center gap-1.5 min-h-[44px] bg-white border border-gray-200 hover:bg-gray-50 text-gray-900 px-4 py-2 rounded-lg text-sm font-bold transition-colors">
                    <mat-icon class="text-[18px]" aria-hidden="true">event_available</mat-icon> Offer booking
                  </a>
                } @else if (bookingsEnabled() === false) {
                  <a routerLink="/admin/bookings" data-testid="setup-bookings"
                     bfTip="Turn on online bookings first, then you can send customers your booking link."
                     class="inline-flex items-center gap-1.5 min-h-[44px] text-blue-700 hover:underline px-2 py-2 text-sm font-bold">
                    <mat-icon class="text-[18px]" aria-hidden="true">event</mat-icon> Set up bookings to offer a time
                  </a>
                }
              </section>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8">
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Service Interest</p>
                  <p class="font-bold text-gray-900">{{ enquiry.serviceInterest }}</p>
                </div>
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Preferred Time</p>
                  <p class="font-bold text-gray-900">{{ enquiry.preferredDateTime || 'Anytime' }}</p>
                </div>
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Suggested Next Action</p>
                  <input aria-label="What's next?" type="text" [ngModel]="enquiry.nextAction" (ngModelChange)="updateField(enquiry.id, 'nextAction', $event)" class="hidden sm:block w-full bg-transparent border-b border-gray-200 focus:border-blue-500 outline-none font-bold text-blue-600 text-sm py-1" placeholder="What's next?">
                  <!-- Phones: a wrapping box so the whole next action is readable. -->
                  <textarea aria-label="What's next?" rows="2" [ngModel]="enquiry.nextAction" (ngModelChange)="updateField(enquiry.id, 'nextAction', $event)" class="sm:hidden w-full resize-none bg-transparent border-b border-gray-200 focus:border-blue-500 outline-none font-bold text-blue-600 text-sm py-1" placeholder="What's next?"></textarea>
                </div>
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Follow-up Date</p>
                  <input type="date" [ngModel]="enquiry.followUpDate" (ngModelChange)="updateField(enquiry.id, 'followUpDate', $event)" class="w-full bg-transparent outline-none font-bold text-gray-900 text-sm py-1 cursor-pointer">
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8">
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Last Contacted</p>
                  <input type="date" [ngModel]="enquiry.lastContactedDate" (ngModelChange)="updateField(enquiry.id, 'lastContactedDate', $event)" class="w-full bg-transparent outline-none font-bold text-gray-900 text-sm py-1 cursor-pointer">
                </div>
                <div class="bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Lead Temperature</p>
                  <select [ngModel]="enquiry.leadScore" (ngModelChange)="updateField(enquiry.id, 'leadScore', $event)" class="w-full bg-transparent border-b border-gray-200 focus:border-blue-500 outline-none font-bold text-sm py-1">
                    @for (q of customization().rules.leadQualities; track q) {
                      <option [value]="q">{{ q }}</option>
                    }
                  </select>
                </div>
              </div>

              @if (enquiry.attachments?.length) {
                <div class="mb-6 space-y-2"><h3 class="font-semibold text-gray-900">Attachments</h3>
                  @for (file of enquiry.attachments; track file.id) {
                    <button type="button" (click)="downloadAttachment(file)" class="block text-sm font-semibold text-blue-700 underline">Download {{ file.name }} ({{ (file.size / 1024).toFixed(0) }} KB)</button>
                  }
                </div>
              }
              @if (enquiry.formData) {
                <div class="mb-8">
                  <div class="flex items-center justify-between mb-2">
                    <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Custom Form Data</p>
                    <button (click)="copyCustomerDetails(enquiry)" class="text-[10px] bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded text-gray-600 font-bold flex items-center gap-1 transition-colors">
                      <mat-icon class="text-[12px]">content_copy</mat-icon> Copy Details
                    </button>
                  </div>
                  <div class="bg-blue-50 border border-blue-100 p-5 rounded-xl text-sm shadow-sm grid grid-cols-1 md:grid-cols-2 gap-4">
                    @for (key of getFormDataKeys(enquiry.formData); track key) {
                      <div class="flex flex-col">
                        <span class="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-0.5">{{ enquiry.formData[key].label }}</span>
                        <span class="font-medium text-blue-900">{{ enquiry.formData[key].value }}</span>
                      </div>
                    }
                  </div>
                </div>
              }

              <div class="mb-8">
                <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">Message</p>
                <div class="bg-white border border-gray-100 p-5 rounded-xl text-gray-600 whitespace-pre-wrap text-sm leading-relaxed shadow-sm">{{ enquiry.message }}</div>
              </div>
              
              <div class="mb-8">
                <p class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                   <mat-icon class="text-[14px]">edit_note</mat-icon> Customer Notes
                </p>
                <textarea aria-label="Add private notes about this lead" rows="3" [ngModel]="enquiry.customerNotes" (ngModelChange)="updateField(enquiry.id, 'customerNotes', $event)" class="w-full p-4 border border-yellow-200 bg-yellow-50 rounded-xl focus:ring-2 focus:ring-yellow-400 outline-none text-gray-700 font-sans text-sm shadow-inner" placeholder="Add private notes about this lead..."></textarea>
              </div>

              <div class="border-t border-gray-100 pt-8 mt-auto">
                <div class="flex justify-between items-center mb-4">
                  <h4 class="font-bold text-gray-900 flex items-center gap-2">
                    <div class="w-6 h-6 bg-gradient-to-tr from-blue-400 to-purple-400 rounded-md flex items-center justify-center">
                       <mat-icon class="text-white text-[14px]">auto_awesome</mat-icon>
                    </div>
                    AI Draft Reply
                  </h4>
                  <div class="flex items-center gap-2">
                    <select [ngModel]="replyIntent()" (ngModelChange)="replyIntent.set($event)" class="bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-bold rounded-lg px-2 py-1.5 outline-none">
                      <option value="reply">Reply</option>
                      <option value="followup">Follow-up</option>
                      <option value="quote">Quote</option>
                      <option value="close-lost">Close (Lost)</option>
                      <option value="booking-confirmation">Booking Confirm</option>
                    </select>
                    <button (click)="generateDraft(enquiry)" [disabled]="isGeneratingDraft" class="text-xs text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg font-bold disabled:opacity-50 flex items-center gap-1 transition-colors">
                      @if(isGeneratingDraft) {
                         <span class="animate-spin h-3 w-3 border-2 border-blue-600 border-t-transparent rounded-full"></span>
                      } @else {
                         <mat-icon class="text-[14px]">auto_awesome</mat-icon> Generate
                      }
                    </button>
                  </div>
                </div>
                @if (enquiry.draftReply) {
                  <textarea rows="6" [ngModel]="enquiry.draftReply" (ngModelChange)="updateDraft(enquiry.id, $event)" class="w-full p-4 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-gray-700 font-sans text-sm bg-gray-50 shadow-inner"></textarea>
                  <div class="mt-4 flex flex-wrap justify-end gap-3">
                     <button (click)="copyToClipboard(enquiry.draftReply)" class="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 px-5 py-2.5 rounded-lg text-sm font-bold transition-colors flex items-center gap-2">
                       <mat-icon class="text-[18px]">content_copy</mat-icon> {{ copySuccess ? 'Copied!' : 'Copy' }}
                     </button>
                     <a [href]="'mailto:' + enquiry.email + '?subject=Re: ' + enquiry.serviceInterest + '&body=' + (enquiry.draftReply | encodeURIComponent)" class="bg-blue-600 shadow-md shadow-blue-100 hover:bg-blue-700 text-white px-5 py-2.5 rounded-lg text-sm font-bold transition-colors flex items-center gap-2">
                       <mat-icon class="text-[18px]">send</mat-icon> Open in Email Client
                     </a>
                  </div>
                } @else {
                  <div class="bg-gray-50 border border-dashed border-gray-200 rounded-xl p-6 text-center">
                    <p class="text-sm text-gray-500 font-medium">Click generate to create an AI-powered reply based on your business profile and this enquiry.</p>
                  </div>
                }
              </div>
            </div>
          } @else {
            <div class="h-full flex items-center justify-center text-gray-500 flex-col gap-4">
              <div class="w-16 h-16 bg-white rounded-2xl shadow-sm border border-gray-100 flex items-center justify-center">
                <mat-icon class="text-3xl text-gray-300">inbox</mat-icon>
              </div>
              <p class="text-sm font-bold">Select an enquiry to view details</p>
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class AdminInboxComponent {
  private ownerApi = inject(OwnerApiService);
  async downloadAttachment(file: EnquiryAttachment): Promise<void> {
    try { await this.ownerApi.download(`/api/attachments/${encodeURIComponent(file.id)}`, file.name); }
    catch { this.toast.error('Could not download the attachment. Please try again.'); }
  }
  private dataService = inject(DataService);
  private aiService = inject(AiService);
  private toast = inject(ToastService);
  subService = inject(SubscriptionService);
  /** True when the server reports SMTP isn't configured (no email alerts). */
  emailAlertsOff = signal(false);
  /** Online bookings switched on? null until known (then the offer button stays hidden). */
  bookingsEnabled = signal<boolean | null>(null);
  private origin = '';

  enquiriesCount = () => this.dataService.enquiries().length;
  searchQuery = signal('');
  activeFilter = signal<InboxFilter>('all');
  replyIntent = signal<ReplyIntent>('reply');
  selectedEnquiry = signal<Enquiry | null>(null);
  isGeneratingDraft = false;
  copySuccess = false;
  customization = this.dataService.customization;

  private pendingLead = signal<string | null>(null);

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID)) && typeof fetch === 'function') {
      fetch('/api/email-alerts/status')
        .then(r => (r.ok ? r.json() : null))
        .then((body: { enabled?: boolean } | null) => this.emailAlertsOff.set(body?.enabled === false))
        .catch(() => undefined);
      this.origin = window.location.origin;
      this.ownerApi.get<{ settings?: { enabled?: boolean } }>('/api/bookings')
        .then(body => this.bookingsEnabled.set(body?.settings?.enabled === true))
        .catch(() => undefined);
    }
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      this.activeFilter.set(inboxFilter(params.get('filter')));
      this.pendingLead.set(params.get('lead'));
    });
    effect(() => {
      const id = this.pendingLead() || this.selectedEnquiry()?.id;
      if (!id) return;
      const enquiry = this.dataService.enquiries().find(item => item.id === id);
      if (enquiry && enquiry !== this.selectedEnquiry()) {
        this.selectedEnquiry.set(enquiry);
        this.pendingLead.set(null);
      }
    });
  }

  filters: { key: InboxFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'new', label: 'New' },
    { key: 'hot', label: 'Hot' },
    { key: 'followup', label: 'Follow-up' },
    { key: 'won', label: 'Won' },
    { key: 'lost', label: 'Lost' },
  ];

  filterCount(key: InboxFilter): number {
    const list = this.dataService.enquiries();
    return list.filter(e => matchesInboxFilter(e, key, localDateKey())).length;
  }

  get filteredEnquiries() {
    const q = this.searchQuery().toLowerCase();
    const filter = this.activeFilter();
    let list = this.dataService.enquiries();

    if (filter !== 'all') {
      list = list.filter(e => matchesInboxFilter(e, filter, localDateKey()));
    }

    if (q) {
      list = list.filter(e =>
        e.name.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        e.serviceInterest.toLowerCase().includes(q)
      );
    }
    return list;
  }

  /** mailto: link inviting the customer to book, or '' when bookings are off or there's no email/site link. */
  bookingOfferHref(enquiry: Enquiry): string {
    if (this.bookingsEnabled() !== true) return '';
    const path = publicSitePath(this.dataService.siteSlug?.(), this.ownerApi.uid?.());
    const url = bookingLink(this.origin, path);
    return bookingOfferMailto(enquiry, { businessName: this.dataService.profile?.().name, bookingUrl: url });
  }

  selectEnquiry(enquiry: Enquiry) {
    this.selectedEnquiry.set(enquiry);
    // On phones the list gives way to the details; start the details at the top.
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setTimeout(() => {
        const pane = document.querySelector<HTMLElement>('[data-testid="enquiry-detail"]');
        if (!pane) return;
        pane.scrollTop = 0;
        pane.focus({ preventScroll: true });
      }, 0);
    }
    this.copySuccess = false;
  }

  backToList() {
    this.selectedEnquiry.set(null);
  }

  updateStatus(id: string, status: string) {
    this.dataService.updateEnquiry(id, { status: status });
    if (this.selectedEnquiry()?.id === id) {
       this.selectedEnquiry.update(e => e ? {...e, status: status } : null);
    }
  }
  
  updateField(id: string, field: keyof Enquiry, value: unknown) {
    this.dataService.updateEnquiry(id, { [field]: value });
    if (this.selectedEnquiry()?.id === id) {
      this.selectedEnquiry.update(e => e ? { ...e, [field]: value } : null);
    }
  }
  
  updateDraft(id: string, draft: string) {
      this.dataService.updateEnquiry(id, { draftReply: draft });
  }

  async copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.copySuccess = true;
      setTimeout(() => this.copySuccess = false, 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  }

  getFormDataKeys(formData: Record<string, { label: string; value: string; type: string }> | undefined): string[] {
    if (!formData) return [];
    return Object.keys(formData);
  }

  async copyCustomerDetails(enquiry: Enquiry) {
    let details = `Name: ${enquiry.name}\nEmail: ${enquiry.email}\nPhone: ${enquiry.phone || 'N/A'}\nService: ${enquiry.serviceInterest}\nTime: ${enquiry.preferredDateTime || 'Anytime'}\n`;
    
    if (enquiry.formData) {
      details += `\n--- Custom Form Data ---\n`;
      for (const key of Object.keys(enquiry.formData)) {
        details += `${enquiry.formData[key].label}: ${enquiry.formData[key].value}\n`;
      }
    }
    
    try {
      await navigator.clipboard.writeText(details);
      this.toast.success('Customer details copied to clipboard!');
    } catch (err) {
      console.error('Failed to copy details', err);
    }
  }

  async generateDraft(enquiry: Enquiry) {
    this.isGeneratingDraft = true;
    try {
      const intent = this.replyIntent();
      const draft = await this.aiService.generateLeadReply(enquiry, this.dataService.profile(), intent);
      this.dataService.updateEnquiry(enquiry.id, { draftReply: draft });
      if (this.selectedEnquiry()?.id === enquiry.id) {
         this.selectedEnquiry.update(e => e ? {...e, draftReply: draft} : null);
      }
    } catch (e) {
      console.error('Failed to generate draft reply:', e);
      this.toast.error('Could not generate a draft reply. Please try again.');
    } finally {
      this.isGeneratingDraft = false;
    }
  }
}
