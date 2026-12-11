import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Loading } from './components/common';
import { Shell } from './components/Shell';
import { OpenRecordsProvider } from './lib/openRecords';
import { SessionProvider, useSession } from './lib/session';
import { DataSearchPage } from './pages/DataSearchPage';
import { DoctorContactsPage } from './pages/DoctorContactsPage';
import { ExamsPage } from './pages/ExamsPage';
import { FollowUpPage } from './pages/FollowUpPage';
import { AccessLogPage } from './pages/AccessLogPage';
import { ArchivePage } from './pages/ArchivePage';
import { ReportsPage } from './pages/ReportsPage';
import { CertificatesModulesPage } from './pages/CertificatesModulesPage';
import { CertificatesPage } from './pages/CertificatesPage';
import { ClinicalEntriesPage } from './pages/ClinicalEntriesPage';
import { DrugHistoryPage, ServiceHistoryPage, TherapyPage } from './pages/HistoryPages';
import { PrescribedDrugsPage, PrescribedServicesPage } from './pages/PrescribedPages';
import { IdentityPage } from './pages/IdentityPage';
import { LocksPage } from './pages/LocksPage';
import { RecoveryPage } from './pages/RecoveryPage';
import { LockScreen, LoginPage } from './pages/LoginPage';
import { MeasurementsPage } from './pages/MeasurementsPage';
import { ScalesPage } from './pages/ScalesPage';
import { AnticoagulationPage } from './pages/AnticoagulationPage';
import { GlucosePage } from './pages/GlucosePage';
import { PasswordPage } from './pages/PasswordPage';
import { PatientsPage } from './pages/PatientsPage';
import { PlansPage } from './pages/PlansPage';
import { PrescriptionEditor } from './pages/PrescriptionEditor';
import { PrivacyPage } from './pages/PrivacyPage';
import { RecordPage } from './pages/RecordPage';
import { HelpPage } from './pages/HelpPage';
import { ReleaseNotesPage } from './pages/ReleaseNotesPage';
import { SchedulePage } from './pages/SchedulePage';
import { ServiceCredentialsPage } from './pages/ServiceCredentialsPage';
import { StudioToolsPage } from './pages/StudioToolsPage';
import { SignQueuePage } from './pages/SignQueuePage';
import { SuppliesPage } from './pages/SuppliesPage';
import { PpipPage } from './pages/PpipPage';
import { ClinicalGovernancePage } from './pages/ClinicalGovernancePage';
import { IntegratedCareSheetPage } from './pages/IntegratedCareSheetPage';
import { RemindersPage } from './pages/RemindersPage';
import { PatientSearchPage } from './pages/PatientSearchPage';
import { FluVaccinationsReportPage } from './pages/FluVaccinationsReportPage';
import { HomeVisitsReportPage } from './pages/HomeVisitsReportPage';
import { PpipReportPage } from './pages/PpipReportPage';
import { SiapContactsPage } from './pages/SiapContactsPage';
import { HealthProfilePage } from './pages/HealthProfilePage';
import { FseAccessPage } from './pages/FseAccessPage';
import { TemplateCertificatesPage } from './pages/TemplateCertificatesPage';
import { WorkInjuryFilesPage } from './pages/WorkInjuryFilesPage';
import { WorkInjuryPage } from './pages/WorkInjuryPage';
import { DisabilityCertificatePage } from './pages/DisabilityCertificatePage';
import { Ss3CertificatePage } from './pages/Ss3CertificatePage';
import { DeathCertificatePage } from './pages/DeathCertificatePage';
import { InfectiousDiseasePage } from './pages/InfectiousDiseasePage';
import { OccupationalDiseasePage } from './pages/OccupationalDiseasePage';
import { TherapyForm } from './pages/TherapyForm';
import { TodayPage } from './pages/TodayPage';
import { AgendaPage } from './pages/AgendaPage';
import { RequestsPage } from './pages/RequestsPage';
import { NewPatientPage } from './pages/NewPatientPage';
import { PatientLayout } from './components/PatientLayout';
import { PatientAdminPage } from './pages/PatientAdminPage';
import { PhoneScanPage } from './pages/PhoneScanPage';

/** Le schermate dopo l'accesso. */
function Screens() {
  const { state } = useSession();
  const { pathname } = useLocation();
  if (state.status === 'loading') return <Loading what="dati della sessione" />;
  // Il ripristino con SPID o CIE (D189) è per chi non riesce a entrare: senza sessione.
  if (state.status === 'anonymous')
    return pathname.startsWith('/ripristino') ? <RecoveryPage /> : <LoginPage />;
  if (state.status === 'locked') return <LockScreen />;
  // Password temporanea (tappa 14): prima di ogni altra schermata, la password nuova.
  if (state.me.devoCambiarePassword) return <PasswordPage forced />;
  return (
    <OpenRecordsProvider>
      <Shell>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/pazienti" element={<PatientsPage />} />
          <Route path="/pazienti/nuovo" element={<NewPatientPage />} />
          {/* La cartella del paziente (D244): fascia fissa, menu delle voci, pagina scelta. */}
          <Route path="/pazienti/:id" element={<PatientLayout />}>
            <Route index element={<RecordPage />} />
            <Route path="amministrazione" element={<PatientAdminPage />} />
            <Route path="ricetta" element={<PrescriptionEditor mode="farmaci" />} />
            <Route path="specialistica" element={<PrescriptionEditor mode="specialistica" />} />
            <Route path="esami" element={<ExamsPage />} />
            <Route path="certificati" element={<CertificatesPage />} />
            <Route path="voci" element={<ClinicalEntriesPage />} />
            <Route path="parametri" element={<MeasurementsPage />} />
            <Route path="scale" element={<ScalesPage />} />
            <Route path="tao" element={<AnticoagulationPage />} />
            <Route path="glicemie" element={<GlucosePage />} />
            <Route path="privacy" element={<PrivacyPage />} />
            <Route path="piani" element={<PlansPage />} />
            <Route path="seguito" element={<FollowUpPage />} />
            <Route path="presidi" element={<SuppliesPage />} />
            <Route path="prestazioni-aggiuntive" element={<PpipPage />} />
            <Route path="profilo-sanitario" element={<HealthProfilePage />} />
            <Route path="fascicolo-regionale" element={<FseAccessPage />} />
            <Route path="registro" element={<AccessLogPage />} />
            <Route path="certificati-e-moduli" element={<CertificatesModulesPage />} />
            <Route path="certificati-modelli" element={<TemplateCertificatesPage />} />
            <Route path="infortuni" element={<WorkInjuryPage />} />
            <Route path="malattie-professionali" element={<OccupationalDiseasePage />} />
            <Route path="malattie-infettive" element={<InfectiousDiseasePage />} />
            <Route path="certificati-introduttivi" element={<DisabilityCertificatePage />} />
            <Route path="certificati-ss3" element={<Ss3CertificatePage />} />
            <Route path="schede-morte" element={<DeathCertificatePage />} />
            <Route path="terapie/nuova" element={<TherapyForm />} />
            <Route path="terapie/:therapyId" element={<TherapyPage />} />
            <Route path="terapie/:therapyId/modifica" element={<TherapyForm />} />
            <Route path="schema-orario" element={<SchedulePage />} />
            <Route path="prestazioni" element={<ServiceHistoryPage />} />
            <Route path="farmaci" element={<PrescribedDrugsPage />} />
            <Route path="farmaci/storico" element={<DrugHistoryPage />} />
            <Route path="visite-ed-esami" element={<PrescribedServicesPage />} />
          </Route>
          <Route path="/agenda" element={<AgendaPage />} />
          <Route path="/richieste" element={<RequestsPage />} />
          <Route path="/ricette" element={<SignQueuePage />} />
          <Route path="/promemoria" element={<RemindersPage />} />
          <Route path="/banche-dati" element={<DataSearchPage />} />
          <Route path="/archivio" element={<ArchivePage />} />
          <Route path="/archivio/riepiloghi" element={<ReportsPage />} />
          <Route path="/archivio/prestazioni-aggiuntive" element={<PpipReportPage />} />
          <Route path="/archivio/accessi-domiciliari" element={<HomeVisitsReportPage />} />
          <Route
            path="/archivio/vaccinazioni-antinfluenzali"
            element={<FluVaccinationsReportPage />}
          />
          <Route path="/archivio/governo-clinico" element={<ClinicalGovernancePage />} />
          <Route
            path="/archivio/governo-clinico/scheda/:area"
            element={<IntegratedCareSheetPage />}
          />
          <Route path="/archivio/ricerche" element={<PatientSearchPage />} />
          <Route path="/archivio/contatti-siap" element={<SiapContactsPage />} />
          <Route path="/archivio/infortuni" element={<WorkInjuryFilesPage />} />
          <Route path="/profilo/credenziali" element={<ServiceCredentialsPage />} />
          <Route path="/profilo/recapiti" element={<DoctorContactsPage />} />
          <Route path="/profilo/password" element={<PasswordPage />} />
          <Route path="/profilo/blocchi" element={<LocksPage />} />
          <Route path="/profilo/identita" element={<IdentityPage />} />
          <Route path="/strumenti" element={<StudioToolsPage />} />
          <Route path="/novita" element={<ReleaseNotesPage />} />
          <Route path="/aiuto" element={<HelpPage />} />
          <Route path="/aiuto/:capitolo" element={<HelpPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </OpenRecordsProvider>
  );
}

/**
 * La pagina del telefono per la scansione (D418) non ha accesso né sessione: solo il codice del QR.
 * Tutte le altre passano dalla sessione.
 */
function Entry() {
  const { pathname } = useLocation();
  if (pathname === '/scansione') return <PhoneScanPage />;
  return (
    <SessionProvider>
      <Screens />
    </SessionProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Entry />
    </BrowserRouter>
  );
}
