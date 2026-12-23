import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updatePassword,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { VaultRole, VaultUserAccount } from '../types/dokan';

const STORAGE_ACCOUNTS_KEY = 'siaam_store_vault_accounts_v1';
const STORAGE_ACTIVE_EMAIL_KEY = 'siaam_store_vault_active_email_v1';

export const SHARED_ACCOUNTS_COLLECTION = 'siaam_store_accounts';
export const SHARED_STORE_USER_ID = 'siaam_store_shared';
export const DEFAULT_SEED_TIMESTAMP = 1000;
export const DEFAULT_ACCOUNT_MANAGER_EMAIL = 'sales@siaamstore.com';
export const DEFAULT_ACCOUNT_MANAGER_NAME = 'Sales Manager (Siaam Store)';

export const STORE_NAME_BN = 'সিয়াম স্টোর';
export const STORE_NAME_EN = 'Siaam Store';
export const STORE_BRANCH_LOCATION = 'Ramchandrapur Haat, Chapainawabganj';
export const STORE_BRANCH_LOCATION_EN = 'Ramchandrapur Haat, Chapainawabganj';
export const STORE_BRANCH_LOCATION_BN = 'রামচন্দ্রপুর হাট, চাঁপাইনবাবগঞ্জ';
export const STORE_PHONE_NUMBERS = '01740999627 & 01303033353';
export const STORE_PHONE_NUMBERS_EN = '01740999627 & 01303033353';
export const STORE_PHONE_NUMBERS_BN = '০১৭৪০৯৯৯৬২৭ ও ০১৩০৩০৩৩৩৫৩';

function parseEnvList(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const ENV_EMERGENCY_ADMIN_EMAILS: string[] = parseEnvList(
  import.meta.env.VITE_EMERGENCY_ADMIN_EMAILS
).map((e) => e.toLowerCase());

export const EMERGENCY_ADMIN_PASSWORDS: string[] = parseEnvList(
  import.meta.env.VITE_EMERGENCY_ADMIN_PASSWORDS
);

const ENV_DELETION_OTP_EMAILS: string[] = parseEnvList(
  import.meta.env.VITE_DELETION_OTP_EMAILS
).map((e) => e.toLowerCase());

export const LOCKED_EMERGENCY_ADMINS: Record<string, string> = Object.fromEntries(
  ENV_EMERGENCY_ADMIN_EMAILS.map((email) => [email, 'Emergency Admin'])
);

export function isLockedEmergencyAdmin(
  emailOrAccount: string | VaultUserAccount
): boolean {
  if (typeof emailOrAccount !== 'string') {
    if (emailOrAccount.isLockedEmergencyAdmin) return true;
    const clean = (emailOrAccount.email || '').trim().toLowerCase();
    return ENV_EMERGENCY_ADMIN_EMAILS.includes(clean);
  }
  const clean = (emailOrAccount || '').trim().toLowerCase();
  return ENV_EMERGENCY_ADMIN_EMAILS.includes(clean);
}

export function isPasswordValidForAccount(
  account: VaultUserAccount,
  inputPassword: string
): boolean {
  const cleanInput = (inputPassword || '').trim();
  if (!cleanInput) return false;
  if (account.password && account.password === cleanInput) {
    return true;
  }
  if (
    isLockedEmergencyAdmin(account) &&
    EMERGENCY_ADMIN_PASSWORDS.length > 0
  ) {
    return EMERGENCY_ADMIN_PASSWORDS.includes(cleanInput);
  }
  return false;
}

function accountDocIdForEmail(email: string): string {
  const sanitized = email
    .trim()
    .toLowerCase()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return `acc_${sanitized.slice(0, 100)}`;
}

function buildFirestorePayload(account: VaultUserAccount, ownerUserId: string) {
  const safeCreatedMillis = Math.max(1000, account.createdAtMillis || DEFAULT_SEED_TIMESTAMP);
  const createdTs = Timestamp.fromMillis(safeCreatedMillis);
  const cleanAuthUid = (account.authUid || '').trim().slice(0, 128);
  return {
    userId: ownerUserId,
    name: (account.name || 'Store User').trim().slice(0, 100) || 'Store User',
    email: account.email.trim().toLowerCase().slice(0, 120),
    password: (account.password || '').trim().slice(0, 120),
    role: account.role,
    addedBy: (account.addedBy || 'System').trim().slice(0, 120) || 'System',
    ...(cleanAuthUid ? { authUid: cleanAuthUid } : {}),
    createdAt: createdTs,
    updatedAt: serverTimestamp(),
  };
}

const SECONDARY_AUTH_APP_NAME = 'siaam_store_user_provisioner';

async function getSecondaryAuth(): Promise<Auth> {
  const existing = getApps().find((a) => a.name === SECONDARY_AUTH_APP_NAME);
  const secondaryApp = existing || initializeApp(firebaseConfig, SECONDARY_AUTH_APP_NAME);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    await setPersistence(secondaryAuth, inMemoryPersistence);
  } catch {
    // Ignore persistence error if already set
  }
  return secondaryAuth;
}

type Listener = () => void;

class VaultAccessService {
  private accounts: VaultUserAccount[] = [];
  private activeSession: VaultUserAccount | null = null;
  private isCloudSynced = false;
  private isAuthReady = false;
  private authCheckSeq = 0;
  private listeners: Set<Listener> = new Set();
  private unsubscribeShared: (() => void) | null = null;
  private listeningUid: string | null = null;
  private provisionedEmailsAttempted: Set<string> = new Set();

  private isApkGoogleAuthBridgeMode(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('apk_google_auth') === '1';
    } catch {
      return false;
    }
  }

  constructor() {
    this.ensureSeededDefaultAccounts();
    if (this.isApkGoogleAuthBridgeMode()) {
      this.isAuthReady = true;
      return;
    }
    this.observeFirebaseAuthAndSync();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }

  getAccounts(): VaultUserAccount[] {
    return this.accounts;
  }

  getActiveSession(): VaultUserAccount | null {
    return this.activeSession;
  }

  getIsAuthReady(): boolean {
    return this.isAuthReady;
  }

  getIsCloudSynced(): boolean {
    return this.isCloudSynced;
  }

  getAuthorizedOtpEmails(): string[] {
    if (ENV_DELETION_OTP_EMAILS.length > 0) {
      return [...ENV_DELETION_OTP_EMAILS];
    }
    const lockedEmails = this.accounts
      .filter((a) => a.isLockedEmergencyAdmin && a.email.includes('@'))
      .map((a) => a.email.toLowerCase().trim());
    if (lockedEmails.length > 0) {
      return Array.from(new Set(lockedEmails));
    }
    const adminEmails = this.accounts
      .filter((a) => a.role === VaultRole.ADMIN && a.email.includes('@'))
      .map((a) => a.email.toLowerCase().trim());
    if (adminEmails.length > 0) {
      return Array.from(new Set(adminEmails));
    }
    if (this.activeSession?.email && this.activeSession.email.includes('@')) {
      return [this.activeSession.email.toLowerCase().trim()];
    }
    return [];
  }

  private readAccountsFromStorage(): VaultUserAccount[] {
    try {
      const raw = localStorage.getItem(STORAGE_ACCOUNTS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.map((item) => {
        const email = String(item.email || '').trim().toLowerCase();
        const role =
          item.role === VaultRole.ADMIN ? VaultRole.ADMIN : VaultRole.ACCOUNT_MANAGER;
        const addedBy = String(item.addedBy || 'System');
        const locked =
          Boolean(item.isLockedEmergencyAdmin) ||
          addedBy === 'Emergency Lock' ||
          isLockedEmergencyAdmin(email);
        return {
          name: String(item.name || 'Store User'),
          email,
          password: String(item.password || ''),
          role: locked ? VaultRole.ADMIN : role,
          addedBy,
          authUid: typeof item.authUid === 'string' && item.authUid.trim() ? item.authUid.trim() : undefined,
          createdAtMillis: Number(item.createdAtMillis) || DEFAULT_SEED_TIMESTAMP,
          updatedAtMillis: Number(item.updatedAtMillis) || DEFAULT_SEED_TIMESTAMP,
          pendingCloudSync: Boolean(item.pendingCloudSync),
          isLockedEmergencyAdmin: locked,
        };
      });
    } catch {
      return [];
    }
  }

  private saveAccountsToStorage(list: VaultUserAccount[]) {
    try {
      localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota issues
    }
  }

  private ensureSeededDefaultAccounts() {
    const existing = [...this.readAccountsFromStorage()];
    let modified = false;

    const envInitialPassword = EMERGENCY_ADMIN_PASSWORDS[0] || '';
    for (const email of ENV_EMERGENCY_ADMIN_EMAILS) {
      const normalized = email.toLowerCase().trim();
      if (!normalized || !normalized.includes('@')) continue;
      const idx = existing.findIndex((a) => a.email.toLowerCase() === normalized);
      if (idx < 0 && envInitialPassword.length >= 6) {
        existing.push({
          name: 'Emergency Admin',
          email: normalized,
          password: envInitialPassword,
          role: VaultRole.ADMIN,
          addedBy: 'Emergency Lock',
          createdAtMillis: DEFAULT_SEED_TIMESTAMP,
          updatedAtMillis: DEFAULT_SEED_TIMESTAMP,
          pendingCloudSync: false,
          isLockedEmergencyAdmin: true,
        });
        modified = true;
      } else if (idx >= 0) {
        const current = existing[idx];
        if (!current.isLockedEmergencyAdmin || current.role !== VaultRole.ADMIN) {
          existing[idx] = {
            ...current,
            role: VaultRole.ADMIN,
            addedBy: 'Emergency Lock',
            isLockedEmergencyAdmin: true,
          };
          modified = true;
        }
      }
    }

    if (modified) {
      this.saveAccountsToStorage(existing);
    }
    this.accounts = existing;
  }

  private stopSharedStoreFirestoreSync() {
    if (this.unsubscribeShared) {
      this.unsubscribeShared();
      this.unsubscribeShared = null;
    }
  }

  private parseAccountDocData(
    data: Record<string, unknown>,
    fallbackEmail: string
  ): VaultUserAccount | null {
    const email = String(data.email || fallbackEmail || '')
      .toLowerCase()
      .trim();
    if (!email || !email.includes('@')) return null;

    const remoteName = String(data.name || '').trim() || 'Store User';
    const remotePassword = String(data.password || '').trim();
    const remoteRole =
      data.role === VaultRole.ADMIN ? VaultRole.ADMIN : VaultRole.ACCOUNT_MANAGER;
    const remoteAddedBy = String(data.addedBy || '').trim() || 'Cloud Sync';
    const remoteCreatedMillis =
      data.createdAt instanceof Timestamp
        ? data.createdAt.toMillis()
        : DEFAULT_SEED_TIMESTAMP;
    const remoteUpdatedMillis =
      data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : Date.now();
    const locked =
      remoteAddedBy === 'Emergency Lock' || isLockedEmergencyAdmin(email);

    const remoteAuthUid =
      typeof data.authUid === 'string' && data.authUid.trim()
        ? data.authUid.trim()
        : undefined;

    return {
      name: remoteName,
      email,
      password: remotePassword,
      role: locked ? VaultRole.ADMIN : remoteRole,
      addedBy: locked ? 'Emergency Lock' : remoteAddedBy,
      authUid: remoteAuthUid,
      createdAtMillis: remoteCreatedMillis,
      updatedAtMillis: remoteUpdatedMillis,
      pendingCloudSync: false,
      isLockedEmergencyAdmin: locked,
    };
  }

  private async stampAccountAuthUid(email: string, uid: string): Promise<void> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanUid = (uid || '').trim();
    if (!cleanEmail || !cleanUid) return;
    const docId = accountDocIdForEmail(cleanEmail);
    try {
      await updateDoc(doc(db, SHARED_ACCOUNTS_COLLECTION, docId), {
        authUid: cleanUid,
        updatedAt: serverTimestamp(),
      });
      const idx = this.accounts.findIndex((a) => a.email.toLowerCase() === cleanEmail);
      if (idx >= 0 && this.accounts[idx].authUid !== cleanUid) {
        const copy = [...this.accounts];
        copy[idx] = { ...copy[idx], authUid: cleanUid };
        this.accounts = copy;
        this.saveAccountsToStorage(copy);
        if (this.activeSession?.email.toLowerCase() === cleanEmail) {
          this.activeSession = copy[idx];
        }
        this.notify();
      }
    } catch {
      // Best-effort authUid stamp
    }
  }

  private hasGoogleProvider(fbUser: FirebaseUser): boolean {
    return fbUser.providerData.some((p) => p.providerId === 'google.com');
  }

  private async ensureCurrentUserHasPasswordLinkedAndUid(
    fbUser: FirebaseUser,
    account: VaultUserAccount
  ): Promise<void> {
    const cleanEmail = (fbUser.email || account.email || '').trim().toLowerCase();
    if (!cleanEmail) return;

    // 1. Bind authUid on their Firestore account doc FIRST (before linkWithCredential,
    //    because linking a password credential can flip fbUser.emailVerified to false).
    if (account.authUid !== fbUser.uid) {
      await this.stampAccountAuthUid(cleanEmail, fbUser.uid);
    }

    // 2. Automatically link Email/Password credential to a Google-signed-in user
    //    so they can sign in with BOTH Google and Email + Vault Password seamlessly.
    const hasPasswordProvider = fbUser.providerData.some(
      (p) => p.providerId === 'password'
    );
    if (!hasPasswordProvider && account.password && account.password.length >= 6) {
      try {
        const cred = EmailAuthProvider.credential(cleanEmail, account.password);
        await linkWithCredential(fbUser, cred);
      } catch {
        // Ignore if already linked, requires recent login, or password provider unavailable
      }
    }
  }

  private async provisionSecondaryEmailPasswordAuth(
    emailInput: string,
    passwordInput: string,
    previousPasswordInput?: string
  ): Promise<string | null> {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    const cleanPassword = (passwordInput || '').trim();
    const prevPassword = (previousPasswordInput || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@') || cleanPassword.length < 6) {
      return null;
    }

    let secondaryAuth: Auth | null = null;
    try {
      secondaryAuth = await getSecondaryAuth();
      try {
        const created = await createUserWithEmailAndPassword(
          secondaryAuth,
          cleanEmail,
          cleanPassword
        );
        return created.user.uid;
      } catch (createErr: unknown) {
        const code =
          typeof createErr === 'object' && createErr !== null && 'code' in createErr
            ? String((createErr as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/email-already-in-use') {
          try {
            const signedIn = await signInWithEmailAndPassword(
              secondaryAuth,
              cleanEmail,
              cleanPassword
            );
            return signedIn.user.uid;
          } catch {
            if (prevPassword && prevPassword !== cleanPassword && prevPassword.length >= 6) {
              try {
                const oldSignIn = await signInWithEmailAndPassword(
                  secondaryAuth,
                  cleanEmail,
                  prevPassword
                );
                await updatePassword(oldSignIn.user, cleanPassword);
                return oldSignIn.user.uid;
              } catch {
                return null;
              }
            }
            return null;
          }
        }
        return null;
      }
    } catch {
      return null;
    } finally {
      if (secondaryAuth) {
        try {
          await firebaseSignOut(secondaryAuth);
        } catch {
          // Ignore secondary signout error
        }
      }
    }
  }

  private async syncMissingAuthUidsForAdmin(accounts: VaultUserAccount[]): Promise<void> {
    const currentEmail = (auth.currentUser?.email || '').trim().toLowerCase();
    for (const acc of accounts) {
      const cleanEmail = acc.email.trim().toLowerCase();
      if (!cleanEmail || acc.authUid || acc.password.length < 6) continue;
      if (cleanEmail === currentEmail) continue;
      if (this.provisionedEmailsAttempted.has(cleanEmail)) continue;
      this.provisionedEmailsAttempted.add(cleanEmail);

      const uid = await this.provisionSecondaryEmailPasswordAuth(
        cleanEmail,
        acc.password
      );
      if (uid) {
        await this.stampAccountAuthUid(cleanEmail, uid);
      }
    }
  }

  private async fetchOwnAccountFromFirestore(
    emailInput: string
  ): Promise<VaultUserAccount | null> {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return null;
    const docId = accountDocIdForEmail(cleanEmail);
    const ref = doc(db, SHARED_ACCOUNTS_COLLECTION, docId);
    try {
      const snap = await getDocFromServer(ref);
      if (!snap.exists()) return null;
      return this.parseAccountDocData(
        snap.data() as Record<string, unknown>,
        cleanEmail
      );
    } catch {
      try {
        const cachedSnap = await getDoc(ref);
        if (!cachedSnap.exists()) return null;
        return this.parseAccountDocData(
          cachedSnap.data() as Record<string, unknown>,
          cleanEmail
        );
      } catch {
        return null;
      }
    }
  }

  private isFirebaseUserAuthorizedForAccount(
    fbUser: FirebaseUser,
    account: VaultUserAccount
  ): boolean {
    if (fbUser.emailVerified || this.hasGoogleProvider(fbUser)) return true;
    return Boolean(account.authUid && account.authUid === fbUser.uid);
  }

  private async resolveSignedInFirebaseUser(
    fbUser: FirebaseUser,
    seq: number
  ): Promise<void> {
    const cleanEmail = (fbUser.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      this.stopSharedStoreFirestoreSync();
      this.listeningUid = null;
      this.activeSession = null;
      try {
        localStorage.removeItem(STORAGE_ACTIVE_EMAIL_KEY);
      } catch {
        // Ignore storage error
      }
      if (seq === this.authCheckSeq) {
        this.isAuthReady = true;
        this.notify();
      }
      return;
    }

    const account = await this.fetchOwnAccountFromFirestore(cleanEmail);
    if (seq !== this.authCheckSeq) return;

    if (!account || !this.isFirebaseUserAuthorizedForAccount(fbUser, account)) {
      this.stopSharedStoreFirestoreSync();
      this.listeningUid = null;
      this.activeSession = null;
      try {
        localStorage.removeItem(STORAGE_ACTIVE_EMAIL_KEY);
      } catch {
        // Ignore storage error
      }
      try {
        await firebaseSignOut(auth);
      } catch {
        // Ignore signout error
      }
      this.isAuthReady = true;
      this.notify();
      return;
    }

    const resolvedAccount: VaultUserAccount =
      fbUser.displayName &&
      account.name !== fbUser.displayName &&
      !isLockedEmergencyAdmin(cleanEmail)
        ? { ...account, name: fbUser.displayName }
        : account;

    this.listeningUid = fbUser.uid;
    this.isCloudSynced = true;
    this.activeSession = resolvedAccount;
    try {
      localStorage.setItem(STORAGE_ACTIVE_EMAIL_KEY, cleanEmail);
    } catch {
      // Ignore storage error
    }

    if (resolvedAccount.role === VaultRole.ADMIN) {
      const existingIdx = this.accounts.findIndex(
        (a) => a.email.toLowerCase() === cleanEmail
      );
      if (existingIdx >= 0) {
        const copy = [...this.accounts];
        copy[existingIdx] = resolvedAccount;
        this.accounts = copy;
      } else {
        this.accounts = [...this.accounts, resolvedAccount];
      }
      this.saveAccountsToStorage(this.accounts);
      this.startSharedStoreFirestoreSync();
    } else {
      this.stopSharedStoreFirestoreSync();
      this.accounts = [resolvedAccount];
      this.saveAccountsToStorage(this.accounts);
    }

    if (resolvedAccount.authUid !== fbUser.uid) {
      await this.stampAccountAuthUid(cleanEmail, fbUser.uid);
      resolvedAccount.authUid = fbUser.uid;
    }

    this.isAuthReady = true;
    this.notify();

    void this.ensureCurrentUserHasPasswordLinkedAndUid(fbUser, resolvedAccount);
  }

  private observeFirebaseAuthAndSync() {
    onAuthStateChanged(auth, (user) => {
      const seq = ++this.authCheckSeq;
      if (!user) {
        this.stopSharedStoreFirestoreSync();
        this.listeningUid = null;
        this.activeSession = null;
        try {
          localStorage.removeItem(STORAGE_ACTIVE_EMAIL_KEY);
        } catch {
          // Ignore storage error
        }
        this.isAuthReady = true;
        this.notify();
        return;
      }

      void this.resolveSignedInFirebaseUser(user, seq);
    });
  }

  private async pushAccountToUserSubcollection(uid: string, account: VaultUserAccount) {
    const docId = accountDocIdForEmail(account.email);
    const userRef = doc(db, 'users', uid, 'vault_accounts', docId);
    try {
      await setDoc(userRef, buildFirestorePayload(account, uid));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/vault_accounts/${docId}`);
    }
  }

  private async pushAccountToFirestore(account: VaultUserAccount) {
    const docId = accountDocIdForEmail(account.email);
    const sharedRef = doc(db, SHARED_ACCOUNTS_COLLECTION, docId);
    const sharedPayload = buildFirestorePayload(account, SHARED_STORE_USER_ID);
    try {
      await setDoc(sharedRef, sharedPayload);
      this.isCloudSynced = true;
      this.markAccountSyncedLocally(account.email, account.updatedAtMillis);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${SHARED_ACCOUNTS_COLLECTION}/${docId}`);
    }

    const uid = auth.currentUser?.uid;
    if (uid) {
      await this.pushAccountToUserSubcollection(uid, account);
    }
  }

  async pushAccountToFirestoreAwait(account: VaultUserAccount): Promise<boolean> {
    try {
      await this.pushAccountToFirestore(account);
      return true;
    } catch {
      return false;
    }
  }

  private markAccountSyncedLocally(email: string, syncedUpdatedAtMillis: number) {
    const idx = this.accounts.findIndex((a) => a.email.toLowerCase() === email.toLowerCase());
    if (idx >= 0) {
      const current = this.accounts[idx];
      if (current.pendingCloudSync && current.updatedAtMillis <= syncedUpdatedAtMillis) {
        const cleared = { ...current, pendingCloudSync: false };
        const updatedList = [...this.accounts];
        updatedList[idx] = cleared;
        this.accounts = updatedList;
        this.saveAccountsToStorage(updatedList);
        if (this.activeSession?.email.toLowerCase() === email.toLowerCase()) {
          this.activeSession = cleared;
        }
        this.notify();
      }
    }
  }

  private async deleteAccountFromFirestore(email: string) {
    const docId = accountDocIdForEmail(email);
    const sharedRef = doc(db, SHARED_ACCOUNTS_COLLECTION, docId);
    try {
      await deleteDoc(sharedRef);
      const uid = auth.currentUser?.uid;
      if (uid) {
        await deleteDoc(doc(db, 'users', uid, 'vault_accounts', docId));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${SHARED_ACCOUNTS_COLLECTION}/${docId}`);
    }
  }

  setActiveSession(account: VaultUserAccount | null) {
    this.activeSession = account;
    try {
      if (!account) {
        localStorage.removeItem(STORAGE_ACTIVE_EMAIL_KEY);
      } else {
        localStorage.setItem(
          STORAGE_ACTIVE_EMAIL_KEY,
          account.email.toLowerCase().trim()
        );
      }
    } catch {
      // Ignore storage error
    }
    this.notify();
  }

  clearSession() {
    this.stopSharedStoreFirestoreSync();
    this.setActiveSession(null);
  }

  private startSharedStoreFirestoreSync() {
    if (!auth.currentUser) {
      return;
    }
    this.stopSharedStoreFirestoreSync();
    const sharedQuery = query(
      collection(db, SHARED_ACCOUNTS_COLLECTION),
      where('userId', '==', SHARED_STORE_USER_ID)
    );
    this.unsubscribeShared = onSnapshot(
      sharedQuery,
      (snapshot) => {
        this.isCloudSynced = true;
        const currentLocalList = this.accounts;
        const localByEmail = new Map(
          currentLocalList.map((a) => [a.email.toLowerCase().trim(), a])
        );

        if (snapshot.empty) {
          currentLocalList.forEach((acc) => {
            void this.pushAccountToFirestore(acc);
          });
          this.notify();
          return;
        }

        const mergedByEmail = new Map<string, VaultUserAccount>();

        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          const email = String(data.email || '').toLowerCase().trim();
          if (!email || !email.includes('@')) return;

          const remoteName = String(data.name || '').trim() || 'Store User';
          const remotePassword = String(data.password || '').trim();
          const remoteRole =
            data.role === VaultRole.ADMIN ? VaultRole.ADMIN : VaultRole.ACCOUNT_MANAGER;
          const remoteAddedBy = String(data.addedBy || '').trim() || 'Cloud Sync';
          const remoteAuthUid =
            typeof data.authUid === 'string' && data.authUid.trim()
              ? data.authUid.trim()
              : undefined;
          const remoteCreatedMillis =
            data.createdAt instanceof Timestamp
              ? data.createdAt.toMillis()
              : DEFAULT_SEED_TIMESTAMP;
          const remoteUpdatedMillis =
            data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : Date.now();

          const localAcc = localByEmail.get(email);
          if (
            localAcc &&
            localAcc.pendingCloudSync &&
            localAcc.updatedAtMillis > remoteUpdatedMillis
          ) {
            mergedByEmail.set(email, {
              ...localAcc,
              authUid: localAcc.authUid || remoteAuthUid,
            });
            void this.pushAccountToFirestore({
              ...localAcc,
              authUid: localAcc.authUid || remoteAuthUid,
            });
          } else {
            const locked =
              remoteAddedBy === 'Emergency Lock' || isLockedEmergencyAdmin(email);
            const resolvedAccount: VaultUserAccount = {
              name: remoteName,
              email,
              password: remotePassword,
              role: locked ? VaultRole.ADMIN : remoteRole,
              addedBy: locked ? 'Emergency Lock' : remoteAddedBy,
              authUid: remoteAuthUid,
              createdAtMillis: remoteCreatedMillis,
              updatedAtMillis: remoteUpdatedMillis,
              pendingCloudSync: false,
              isLockedEmergencyAdmin: locked,
            };
            mergedByEmail.set(email, resolvedAccount);
          }
        });

        currentLocalList.forEach((localAcc) => {
          const cleanEmail = localAcc.email.toLowerCase().trim();
          if (!mergedByEmail.has(cleanEmail) && localAcc.pendingCloudSync) {
            mergedByEmail.set(cleanEmail, localAcc);
            void this.pushAccountToFirestore(localAcc);
          }
        });

        const envInitialPassword = EMERGENCY_ADMIN_PASSWORDS[0] || '';
        for (const envEmail of ENV_EMERGENCY_ADMIN_EMAILS) {
          const normalized = envEmail.toLowerCase().trim();
          if (!normalized || !normalized.includes('@')) continue;
          if (!mergedByEmail.has(normalized) && envInitialPassword.length >= 6) {
            const seeded: VaultUserAccount = {
              name: 'Emergency Admin',
              email: normalized,
              password: envInitialPassword,
              role: VaultRole.ADMIN,
              addedBy: 'Emergency Lock',
              createdAtMillis: DEFAULT_SEED_TIMESTAMP,
              updatedAtMillis: DEFAULT_SEED_TIMESTAMP,
              pendingCloudSync: false,
              isLockedEmergencyAdmin: true,
            };
            mergedByEmail.set(normalized, seeded);
            void this.pushAccountToFirestore(seeded);
          }
        }

        const finalAccounts = Array.from(mergedByEmail.values());
        this.saveAccountsToStorage(finalAccounts);
        this.accounts = finalAccounts;

        if (this.activeSession) {
          const refreshed = finalAccounts.find(
            (a) => a.email.toLowerCase() === this.activeSession?.email.toLowerCase()
          );
          if (refreshed) {
            this.activeSession = refreshed;
          }
        }
        this.notify();

        if (this.activeSession?.role === VaultRole.ADMIN) {
          void this.syncMissingAuthUidsForAdmin(finalAccounts);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, SHARED_ACCOUNTS_COLLECTION);
      }
    );
  }

  async refreshAccountFromFirestoreIfNeeded(emailInput: string): Promise<void> {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return;
    const docId = accountDocIdForEmail(cleanEmail);
    try {
      const snap = await getDocFromServer(doc(db, SHARED_ACCOUNTS_COLLECTION, docId));
      if (snap.exists()) {
        const data = snap.data();
        const email = String(data.email || '').toLowerCase().trim();
        if (!email) return;
        const remoteAddedBy = String(data.addedBy || '').trim() || 'Cloud Sync';
        const locked =
          remoteAddedBy === 'Emergency Lock' || isLockedEmergencyAdmin(email);
        const remoteName = String(data.name || '').trim() || 'Store User';
        const remotePassword = String(data.password || '').trim();
        const remoteRole =
          data.role === VaultRole.ADMIN ? VaultRole.ADMIN : VaultRole.ACCOUNT_MANAGER;
        const remoteUpdatedMillis =
          data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : Date.now();

        const remoteAuthUid =
          typeof data.authUid === 'string' && data.authUid.trim()
            ? data.authUid.trim()
            : undefined;

        const fetched: VaultUserAccount = {
          name: remoteName,
          email,
          password: remotePassword,
          role: locked ? VaultRole.ADMIN : remoteRole,
          addedBy: locked ? 'Emergency Lock' : remoteAddedBy,
          authUid: remoteAuthUid,
          createdAtMillis: DEFAULT_SEED_TIMESTAMP,
          updatedAtMillis: remoteUpdatedMillis,
          pendingCloudSync: false,
          isLockedEmergencyAdmin: locked,
        };

        const list = [...this.accounts];
        const idx = list.findIndex((a) => a.email.toLowerCase() === email);
        if (idx >= 0) {
          list[idx] = fetched;
        } else {
          list.push(fetched);
        }
        this.accounts = list;
        this.saveAccountsToStorage(list);
        this.notify();
      }
    } catch {
      // Best-effort server refresh
    }
  }

  authenticateWithEmailPassword(emailInput: string, passwordInput: string): VaultUserAccount {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    const cleanPassword = (passwordInput || '').trim();

    if (!cleanEmail) {
      throw new Error('Please enter your registered system email.');
    }
    if (!cleanPassword) {
      throw new Error('Please enter your vault password.');
    }

    const account = this.accounts.find((a) => a.email.toLowerCase() === cleanEmail);
    if (!account) {
      throw new Error(
        `Unauthorized email (${cleanEmail}). Only registered Admin or Account Manager accounts can sign in.`
      );
    }

    if (!isPasswordValidForAccount(account, cleanPassword)) {
      throw new Error('Incorrect vault password. Please verify your credentials.');
    }

    this.setActiveSession(account);
    return account;
  }

  async authenticateWithEmailPasswordCloudAware(
    emailInput: string,
    passwordInput: string
  ): Promise<VaultUserAccount> {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    const cleanPassword = (passwordInput || '').trim();

    if (!cleanEmail) {
      throw new Error('Please enter your registered system email.');
    }
    if (!cleanPassword) {
      throw new Error('Please enter your vault password.');
    }

    let fbUser: FirebaseUser;
    try {
      const cred = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        cleanPassword
      );
      fbUser = cred.user;
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/too-many-requests') {
        throw new Error(
          'Too many login attempts. Please wait a minute and try again, or use "Sign in with Google".'
        );
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Email/Password sign-in is not enabled in Firebase Console yet. Please use "Sign in with Google".'
        );
      }
      throw new Error(
        'Incorrect email or password. If this is your first time using Email & Password login, tap "Sign in with Google" once to link your password automatically, or ask a Store Admin to check your credentials in User Management.'
      );
    }

    const existing = await this.fetchOwnAccountFromFirestore(cleanEmail);
    if (!existing || !this.isFirebaseUserAuthorizedForAccount(fbUser, existing)) {
      await firebaseSignOut(auth);
      throw new Error(
        `Access Denied: Your account (${cleanEmail}) is not authorized in Siaam Store. Ask a Store Admin to add or re-save this account in User Management.`
      );
    }

    this.isCloudSynced = true;
    this.isAuthReady = true;

    if (existing.role === VaultRole.ADMIN) {
      const idx = this.accounts.findIndex(
        (a) => a.email.toLowerCase() === cleanEmail
      );
      if (idx >= 0) {
        const copy = [...this.accounts];
        copy[idx] = existing;
        this.accounts = copy;
      } else {
        this.accounts = [...this.accounts, existing];
      }
      this.saveAccountsToStorage(this.accounts);
      this.startSharedStoreFirestoreSync();
    } else {
      this.stopSharedStoreFirestoreSync();
      this.accounts = [existing];
      this.saveAccountsToStorage(this.accounts);
    }

    this.setActiveSession(existing);
    void this.ensureCurrentUserHasPasswordLinkedAndUid(fbUser, existing);
    return existing;
  }

  private async finalizeGoogleFirebaseUser(
    fbUser: FirebaseUser
  ): Promise<VaultUserAccount> {
    const cleanEmail = (fbUser.email || '').trim().toLowerCase();
    if (!cleanEmail || (!fbUser.emailVerified && !this.hasGoogleProvider(fbUser))) {
      await firebaseSignOut(auth);
      throw new Error(
        'Google Sign-In failed: Could not verify your Google account email.'
      );
    }

    const existing = await this.fetchOwnAccountFromFirestore(cleanEmail);
    if (!existing) {
      await firebaseSignOut(auth);
      throw new Error(
        `Access Denied: Your Google account (${cleanEmail}) is not registered in Siaam Store. Ask a Store Admin to add this email in User Management.`
      );
    }

    const updatedAccount: VaultUserAccount =
      fbUser.displayName &&
      existing.name !== fbUser.displayName &&
      !isLockedEmergencyAdmin(cleanEmail)
        ? { ...existing, name: fbUser.displayName }
        : existing;

    if (updatedAccount.authUid !== fbUser.uid) {
      await this.stampAccountAuthUid(cleanEmail, fbUser.uid);
      updatedAccount.authUid = fbUser.uid;
    }

    this.isCloudSynced = true;
    this.isAuthReady = true;

    if (updatedAccount.role === VaultRole.ADMIN) {
      const idx = this.accounts.findIndex(
        (a) => a.email.toLowerCase() === cleanEmail
      );
      if (idx >= 0) {
        const copy = [...this.accounts];
        copy[idx] = updatedAccount;
        this.accounts = copy;
      } else {
        this.accounts = [...this.accounts, updatedAccount];
      }
      this.saveAccountsToStorage(this.accounts);
      this.startSharedStoreFirestoreSync();
    } else {
      this.stopSharedStoreFirestoreSync();
      this.accounts = [updatedAccount];
      this.saveAccountsToStorage(this.accounts);
    }

    this.setActiveSession(updatedAccount);
    void this.ensureCurrentUserHasPasswordLinkedAndUid(fbUser, updatedAccount);
    return updatedAccount;
  }

  async signInAdminWithGooglePopup(): Promise<VaultUserAccount> {
    const cred = await signInWithPopup(auth, googleProvider);
    return this.finalizeGoogleFirebaseUser(cred.user);
  }

  async signInAdminWithGoogleCredential(
    idToken: string,
    accessToken?: string
  ): Promise<VaultUserAccount> {
    const cleanIdToken = (idToken || '').trim();
    const cleanAccessToken = (accessToken || '').trim();
    if (!cleanIdToken && !cleanAccessToken) {
      throw new Error(
        'Google Sign-In failed: Missing authentication token from device account.'
      );
    }
    const credential = GoogleAuthProvider.credential(
      cleanIdToken || null,
      cleanAccessToken || null
    );
    const cred = await signInWithCredential(auth, credential);
    return this.finalizeGoogleFirebaseUser(cred.user);
  }

  verifyAdminForEmailReset(emailInput: string): VaultUserAccount {
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid registered email address.');
    }
    const account = this.accounts.find((a) => a.email.toLowerCase() === cleanEmail);
    if (!account) {
      throw new Error('This email is not registered as an Admin. Please ask a Store Admin for help.');
    }
    if (account.role !== VaultRole.ADMIN) {
      throw new Error(
        'Account Managers cannot reset their password or sign in with Google. Please ask a Store Admin for help to reset your password.'
      );
    }
    return account;
  }

  async changePasswordAndSyncToFirebase(
    emailInput: string,
    currentPasswordInput: string,
    newPasswordInput: string
  ): Promise<VaultUserAccount> {
    await this.refreshAccountFromFirestoreIfNeeded(emailInput);
    const cleanEmail = (emailInput || '').trim().toLowerCase();
    const currentPassword = (currentPasswordInput || '').trim();
    const newPassword = (newPasswordInput || '').trim();

    if (!cleanEmail) {
      throw new Error('Please enter your registered email.');
    }
    const list = [...this.accounts];
    const index = list.findIndex((a) => a.email.toLowerCase() === cleanEmail);
    if (index < 0) {
      throw new Error(`No registered account found for ${cleanEmail}.`);
    }

    const existing = list[index];
    if (isLockedEmergencyAdmin(existing)) {
      throw new Error(
        `Locked Emergency Admin (${cleanEmail}): Emergency passwords are permanently locked and cannot be modified.`
      );
    }
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    if (!isPasswordValidForAccount(existing, currentPassword)) {
      throw new Error(`Current password is incorrect for ${cleanEmail}.`);
    }

    const now = Date.now();
    const updated: VaultUserAccount = {
      ...existing,
      password: newPassword,
      addedBy: 'Changed Password',
      updatedAtMillis: now,
      pendingCloudSync: true,
    };

    list[index] = updated;
    this.accounts = list;
    this.saveAccountsToStorage(list);
    if (this.activeSession?.email.toLowerCase() === cleanEmail) {
      this.activeSession = updated;
    }
    this.notify();

    // Sync new password to Firebase Authentication too
    const fbUser = auth.currentUser;
    if (fbUser && (fbUser.email || '').toLowerCase() === cleanEmail) {
      try {
        const hasPasswordProvider = fbUser.providerData.some(
          (p) => p.providerId === 'password'
        );
        if (!hasPasswordProvider) {
          await linkWithCredential(
            fbUser,
            EmailAuthProvider.credential(cleanEmail, newPassword)
          );
        } else {
          try {
            await updatePassword(fbUser, newPassword);
          } catch {
            await reauthenticateWithCredential(
              fbUser,
              EmailAuthProvider.credential(cleanEmail, currentPassword)
            );
            await updatePassword(fbUser, newPassword);
          }
        }
      } catch {
        // Best-effort Firebase Auth password sync
      }
    } else {
      await this.provisionSecondaryEmailPasswordAuth(
        cleanEmail,
        newPassword,
        currentPassword
      );
    }

    await this.pushAccountToFirestoreAwait(updated);
    return updated;
  }

  async resetPasswordByAdminAndSyncToFirebase(
    targetEmailInput: string,
    newPasswordInput: string
  ): Promise<VaultUserAccount> {
    await this.refreshAccountFromFirestoreIfNeeded(targetEmailInput);
    const adminAcc = this.verifyAdminForEmailReset(targetEmailInput);
    const cleanEmail = adminAcc.email.toLowerCase();
    const newPassword = (newPasswordInput || '').trim();

    if (isLockedEmergencyAdmin(adminAcc)) {
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
      } catch {
        // Best-effort Firebase Auth email dispatch
      }
      return adminAcc;
    }

    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }

    const list = [...this.accounts];
    const index = list.findIndex((a) => a.email.toLowerCase() === cleanEmail);
    if (index < 0) {
      throw new Error(`Account not found: ${cleanEmail}`);
    }

    const now = Date.now();
    const updated: VaultUserAccount = {
      ...list[index],
      password: newPassword,
      addedBy: 'Reset via Forgot Password',
      updatedAtMillis: now,
      pendingCloudSync: true,
    };
    list[index] = updated;
    this.accounts = list;
    this.saveAccountsToStorage(list);
    if (this.activeSession?.email.toLowerCase() === cleanEmail) {
      this.activeSession = updated;
    }
    this.notify();
    await this.pushAccountToFirestoreAwait(updated);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch {
      // Best-effort Firebase Auth email dispatch
    }
    return updated;
  }

  addAccountByAdmin(
    nameInput: string,
    emailInput: string,
    passwordInput: string,
    role: VaultRole
  ): VaultUserAccount {
    if (this.activeSession && this.activeSession.role !== VaultRole.ADMIN) {
      throw new Error('Only Admin can add or update accounts.');
    }

    const cleanEmail = (emailInput || '').trim().toLowerCase();
    const fallbackName = cleanEmail.split('@')[0] || 'Store User';
    const cleanName =
      (nameInput || '').trim() ||
      fallbackName.charAt(0).toUpperCase() + fallbackName.slice(1);
    const cleanPassword = (passwordInput || '').trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    const list = [...this.accounts];
    const existingIdx = list.findIndex((a) => a.email.toLowerCase() === cleanEmail);
    if (
      isLockedEmergencyAdmin(cleanEmail) ||
      (existingIdx >= 0 && isLockedEmergencyAdmin(list[existingIdx]))
    ) {
      throw new Error(
        `Locked Emergency Admin (${cleanEmail}) is permanently protected and cannot be edited by anyone.`
      );
    }
    if (cleanPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    if (existingIdx >= 0) {
      const existing = list[existingIdx];
      if (
        existing.role === VaultRole.ACCOUNT_MANAGER &&
        role !== VaultRole.ACCOUNT_MANAGER
      ) {
        const managerCount = list.filter(
          (a) => a.role === VaultRole.ACCOUNT_MANAGER
        ).length;
        if (managerCount <= 1) {
          throw new Error(
            'At least 1 Account Manager account is mandatory for shop sales.'
          );
        }
      }
    }

    const now = Date.now();
    const existingAuthUid = existingIdx >= 0 ? list[existingIdx].authUid : undefined;
    const previousPassword = existingIdx >= 0 ? list[existingIdx].password : undefined;
    const newAccount: VaultUserAccount = {
      name: cleanName,
      email: cleanEmail,
      password: cleanPassword,
      role,
      addedBy: this.activeSession?.email || 'Admin',
      authUid: existingAuthUid,
      createdAtMillis: existingIdx >= 0 ? list[existingIdx].createdAtMillis : now,
      updatedAtMillis: now,
      pendingCloudSync: true,
      isLockedEmergencyAdmin: false,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = newAccount;
    } else {
      list.push(newAccount);
    }

    this.accounts = list;
    this.saveAccountsToStorage(list);
    void (async () => {
      const uid = await this.provisionSecondaryEmailPasswordAuth(
        cleanEmail,
        cleanPassword,
        previousPassword
      );
      const accountToPush = uid ? { ...newAccount, authUid: uid } : newAccount;
      if (uid) {
        const idx = this.accounts.findIndex(
          (a) => a.email.toLowerCase() === cleanEmail
        );
        if (idx >= 0) {
          const copy = [...this.accounts];
          copy[idx] = { ...copy[idx], authUid: uid };
          this.accounts = copy;
          this.saveAccountsToStorage(copy);
        }
      }
      await this.pushAccountToFirestore(accountToPush);
    })();
    if (this.activeSession?.email.toLowerCase() === cleanEmail) {
      this.activeSession = newAccount;
    }
    this.notify();
    return newAccount;
  }

  editAccountByAdmin(
    originalEmailInput: string,
    newNameInput: string,
    newEmailInput: string,
    newPasswordInput: string,
    newRole: VaultRole
  ): VaultUserAccount {
    if (this.activeSession && this.activeSession.role !== VaultRole.ADMIN) {
      throw new Error('Only Admin can edit user accounts.');
    }

    const cleanOriginalEmail = (originalEmailInput || '').trim().toLowerCase();
    const cleanNewEmail = (newEmailInput || '').trim().toLowerCase();
    const fallbackName = cleanNewEmail.split('@')[0] || 'Store User';
    const cleanNewName =
      (newNameInput || '').trim() ||
      fallbackName.charAt(0).toUpperCase() + fallbackName.slice(1);
    const cleanNewPassword = (newPasswordInput || '').trim();

    const list = [...this.accounts];
    const targetIdx = list.findIndex((a) => a.email.toLowerCase() === cleanOriginalEmail);
    if (targetIdx < 0) {
      throw new Error(`Account not found (${cleanOriginalEmail}).`);
    }

    const target = list[targetIdx];
    if (
      isLockedEmergencyAdmin(target) ||
      isLockedEmergencyAdmin(cleanOriginalEmail) ||
      isLockedEmergencyAdmin(cleanNewEmail)
    ) {
      throw new Error(
        'Locked Emergency Admin accounts cannot be edited by anyone.'
      );
    }
    if (!cleanNewEmail || !cleanNewEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (cleanNewPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    if (cleanOriginalEmail !== cleanNewEmail) {
      const duplicate = list.some((a) => a.email.toLowerCase() === cleanNewEmail);
      if (duplicate) {
        throw new Error(`Another account with email ${cleanNewEmail} already exists.`);
      }
    }

    if (
      target.role === VaultRole.ACCOUNT_MANAGER &&
      newRole !== VaultRole.ACCOUNT_MANAGER
    ) {
      const managerCount = list.filter(
        (a) => a.role === VaultRole.ACCOUNT_MANAGER
      ).length;
      if (managerCount <= 1) {
        throw new Error(
          'At least 1 Account Manager account is mandatory! Cannot change role of the last Account Manager.'
        );
      }
    }

    const now = Date.now();
    const updatedAccount: VaultUserAccount = {
      ...target,
      name: cleanNewName,
      email: cleanNewEmail,
      password: cleanNewPassword,
      role: newRole,
      addedBy: 'Edited by Admin',
      authUid: cleanOriginalEmail === cleanNewEmail ? target.authUid : undefined,
      updatedAtMillis: now,
      pendingCloudSync: true,
    };

    list[targetIdx] = updatedAccount;
    this.accounts = list;
    this.saveAccountsToStorage(list);

    if (cleanOriginalEmail !== cleanNewEmail) {
      void this.deleteAccountFromFirestore(cleanOriginalEmail);
    }
    void (async () => {
      const uid = await this.provisionSecondaryEmailPasswordAuth(
        cleanNewEmail,
        cleanNewPassword,
        cleanOriginalEmail === cleanNewEmail ? target.password : undefined
      );
      const accountToPush = uid
        ? { ...updatedAccount, authUid: uid }
        : updatedAccount;
      if (uid) {
        const idx = this.accounts.findIndex(
          (a) => a.email.toLowerCase() === cleanNewEmail
        );
        if (idx >= 0) {
          const copy = [...this.accounts];
          copy[idx] = { ...copy[idx], authUid: uid };
          this.accounts = copy;
          this.saveAccountsToStorage(copy);
        }
      }
      await this.pushAccountToFirestore(accountToPush);
    })();

    if (this.activeSession?.email.toLowerCase() === cleanOriginalEmail) {
      this.setActiveSession(updatedAccount);
    }
    this.notify();
    return updatedAccount;
  }

  removeAccountByAdmin(targetEmailInput: string): void {
    if (this.activeSession && this.activeSession.role !== VaultRole.ADMIN) {
      throw new Error('Only Admin can remove accounts.');
    }

    const cleanTarget = (targetEmailInput || '').trim().toLowerCase();
    const list = [...this.accounts];
    const target = list.find((a) => a.email.toLowerCase() === cleanTarget);
    if (!target) {
      throw new Error(`Account not found (${cleanTarget}).`);
    }
    if (isLockedEmergencyAdmin(target)) {
      throw new Error(
        `Locked Emergency Admin (${cleanTarget}) is permanently locked and cannot be removed by anyone.`
      );
    }

    if (target.role === VaultRole.ACCOUNT_MANAGER) {
      const managerCount = list.filter(
        (a) => a.role === VaultRole.ACCOUNT_MANAGER
      ).length;
      if (managerCount <= 1) {
        throw new Error(
          'At least 1 Account Manager account is mandatory and cannot be removed.'
        );
      }
    }

    if (target.role === VaultRole.ADMIN) {
      const adminCount = list.filter((a) => a.role === VaultRole.ADMIN).length;
      if (adminCount <= 1) {
        throw new Error('Cannot remove the last remaining Admin.');
      }
      if (this.activeSession?.email.toLowerCase() === cleanTarget) {
        throw new Error('Cannot remove your own currently logged-in Admin account.');
      }
    }

    const filtered = list.filter((a) => a.email.toLowerCase() !== cleanTarget);
    this.accounts = filtered;
    this.saveAccountsToStorage(filtered);
    void this.deleteAccountFromFirestore(cleanTarget);
    this.notify();
  }

  async signOutVaultAndFirebase(): Promise<void> {
    this.clearSession();
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore signout error
    }
  }
}

export const vaultAccessService = new VaultAccessService();
