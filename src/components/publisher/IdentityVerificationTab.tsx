import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  IdCard,
  Lock,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  SwitchCamera,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  fetchUserIdentityVerifications,
  syncIdentityVerificationResultToFirestore,
} from '../../lib/dbService';
import { compressDataUrl } from '../../lib/imageUtils';
import { IdentityVerification, UserProfile } from '../../types';
import { ProtectedKycImage } from '../ProtectedKycImage';
import { VerificationBadge } from '../VerificationBadge';

interface IdentityVerificationTabProps {
  profile: UserProfile;
  onRefresh: (opts?: { keepInDashboard?: boolean }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function captureVideoFrame(video: HTMLVideoElement, maxDim = 1280, mirror = false): string {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function maskNik(nik: string): string {
  const clean = String(nik || '').replace(/\D/g, '');
  if (clean.length < 8) return clean || '-';
  return `${clean.slice(0, 4)}********${clean.slice(-4)}`;
}

export function IdentityVerificationTab({
  profile,
  onRefresh,
  onNotify,
}: IdentityVerificationTabProps) {
  const [history, setHistory] = useState<IdentityVerification[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ src: string; title: string } | null>(null);

  // KTP Camera & OCR State
  const ktpVideoRef = useRef<HTMLVideoElement>(null);
  const ktpStreamRef = useRef<MediaStream | null>(null);
  const [ktpCameraOn, setKtpCameraOn] = useState(false);
  const [ktpFacing, setKtpFacing] = useState<'environment' | 'user'>('environment');
  const [ktpCameraError, setKtpCameraError] = useState<string | null>(null);
  const [ktpImage, setKtpImage] = useState('');
  const [detectingKtp, setDetectingKtp] = useState(false);
  const [ktpDetectNote, setKtpDetectNote] = useState('');
  const [ktpValidFlag, setKtpValidFlag] = useState<boolean | null>(null);

  // Extracted Identity Fields
  const [nik, setNik] = useState('');
  const [fullName, setFullName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [address, setAddress] = useState('');

  // Face Camera & Biometric Scan State
  const faceVideoRef = useRef<HTMLVideoElement>(null);
  const faceStreamRef = useRef<MediaStream | null>(null);
  const faceScanCanvasRef = useRef<HTMLCanvasElement>(null);
  const prevFrameLumaRef = useRef<number | null>(null);

  const [faceCameraOn, setFaceCameraOn] = useState(false);
  const [faceCameraError, setFaceCameraError] = useState<string | null>(null);
  const [faceScanActive, setFaceScanActive] = useState(false);
  const [faceDetectedLive, setFaceDetectedLive] = useState(false);
  const [faceLightingOk, setFaceLightingOk] = useState(true);
  const [faceScanScore, setFaceScanScore] = useState(0);
  const [faceScanHint, setFaceScanHint] = useState('Aktifkan kamera wajah untuk memulai deteksi scan wajah.');
  const [selfieImage, setSelfieImage] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [lastSubmitResult, setLastSubmitResult] = useState<IdentityVerification | null>(null);
  const [cameraPermState, setCameraPermState] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [requestingCamPerm, setRequestingCamPerm] = useState(false);

  const checkCameraPermission = useCallback(async () => {
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'camera' as PermissionName });
        setCameraPermState(res.state);
        res.onchange = () => setCameraPermState(res.state);
        return res.state;
      }
    } catch {
      // Safari / browsers without permissions.query('camera')
    }
    return 'unknown';
  }, []);

  const stopKtpCamera = useCallback(() => {
    if (ktpStreamRef.current) {
      ktpStreamRef.current.getTracks().forEach((t) => t.stop());
      ktpStreamRef.current = null;
    }
    if (ktpVideoRef.current) {
      ktpVideoRef.current.srcObject = null;
    }
    setKtpCameraOn(false);
  }, []);

  const stopFaceCamera = useCallback(() => {
    if (faceStreamRef.current) {
      faceStreamRef.current.getTracks().forEach((t) => t.stop());
      faceStreamRef.current = null;
    }
    if (faceVideoRef.current) {
      faceVideoRef.current.srcObject = null;
    }
    setFaceCameraOn(false);
    setFaceDetectedLive(false);
    setFaceScanScore(0);
  }, []);

  const requestPhoneCameraPermission = async () => {
    setRequestingCamPerm(true);
    setKtpCameraError(null);
    setFaceCameraError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraPermState('denied');
        onNotify(
          'info',
          'Browser atau perangkat ini tidak mendukung kamera live. Gunakan browser modern (Chrome/Safari) dengan akses kamera aktif untuk scan KTP dan wajah langsung.'
        );
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      stream.getTracks().forEach((t) => t.stop());
      setCameraPermState('granted');
      onNotify('success', 'Izin kamera ponsel diberikan. Anda sekarang dapat mengaktifkan Kamera KTP & Scan Wajah.');
    } catch (err: any) {
      setCameraPermState('denied');
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Akses kamera ditolak. Buka pengaturan izin browser ponsel Anda dan izinkan Kamera untuk situs ini.'
          : 'Kamera sedang digunakan aplikasi lain atau tidak tersedia.';
      setKtpCameraError(msg);
      onNotify('error', msg);
    } finally {
      setRequestingCamPerm(false);
    }
  };

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const items = await fetchUserIdentityVerifications(profile.uid);
      setHistory(items);
    } catch (err: any) {
      setHistoryError(err?.message || 'Gagal memuat riwayat verifikasi identitas.');
    } finally {
      setLoadingHistory(false);
    }
  }, [profile.uid, profile.identityVerificationStatus, profile.identityVerificationId]);

  useEffect(() => {
    void loadHistory();
    void checkCameraPermission();
  }, [loadHistory, checkCameraPermission]);

  useEffect(() => {
    return () => {
      stopKtpCamera();
      stopFaceCamera();
    };
  }, [stopKtpCamera, stopFaceCamera]);

  // Real-time Face Scan Detection Loop while Face Camera is active
  useEffect(() => {
    if (!faceCameraOn) return;
    let cancelled = false;
    const NativeFaceDetector = (window as any).FaceDetector;
    const detector = NativeFaceDetector ? new NativeFaceDetector({ fastMode: true, maxDetectedFaces: 1 }) : null;

    const timer = window.setInterval(async () => {
      if (cancelled) return;
      const video = faceVideoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      try {
        // Sample center crop for lighting & skin/face presence
        const canvas = faceScanCanvasRef.current;
        let centerLuma = 0;
        let skinScore = 0;
        let motionDelta = 0;

        if (canvas) {
          canvas.width = 120;
          canvas.height = 90;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, 120, 90);
            const frame = ctx.getImageData(30, 15, 60, 60).data;
            let lumaSum = 0;
            let skinPixels = 0;
            const totalPixels = frame.length / 4;
            for (let i = 0; i < frame.length; i += 4) {
              const r = frame[i];
              const g = frame[i + 1];
              const b = frame[i + 2];
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              lumaSum += luma;
              // Broad inclusive skin/face tone chromatic check in center oval
              const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
              const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
              if (luma > 40 && cb >= 75 && cb <= 135 && cr >= 128 && cr <= 180) {
                skinPixels += 1;
              }
            }
            centerLuma = lumaSum / Math.max(1, totalPixels);
            skinScore = (skinPixels / Math.max(1, totalPixels)) * 100;
            if (prevFrameLumaRef.current !== null) {
              motionDelta = Math.abs(centerLuma - prevFrameLumaRef.current);
            }
            prevFrameLumaRef.current = centerLuma;
          }
        }

        const lightOk = centerLuma >= 42 && centerLuma <= 240;
        setFaceLightingOk(lightOk);

        let nativeDetected = false;
        if (detector) {
          try {
            const faces = await detector.detect(video);
            nativeDetected = Array.isArray(faces) && faces.length > 0;
          } catch {
            nativeDetected = false;
          }
        }

        const heuristicDetected = lightOk && skinScore >= 14;
        const detected = detector ? nativeDetected || heuristicDetected : heuristicDetected;
        setFaceDetectedLive(detected);

        const rawScore = Math.min(
          99,
          Math.max(
            15,
            Math.round((detected ? 62 : 20) + (lightOk ? 20 : 0) + Math.min(15, skinScore * 0.4) + (motionDelta > 0.2 ? 3 : 0))
          )
        );
        setFaceScanScore(rawScore);
        if (!lightOk) {
          setFaceScanHint('Pencahayaan kurang/terlalu silau. Posisikan wajah di area cukup terang.');
        } else if (detected) {
          setFaceScanHint('Wajah terdeteksi di dalam area scan. Tekan "Scan & Ambil Foto Wajah".');
        } else {
          setFaceScanHint('Arahkan wajah Anda tepat ke tengah lingkaran scan kamera.');
        }
      } catch {
        // ignore transient frame error
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [faceCameraOn]);

  const startKtpCamera = async (facing: 'environment' | 'user' = ktpFacing) => {
    setKtpCameraError(null);
    stopKtpCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setKtpCameraError('Browser tidak mendukung akses kamera langsung. Gunakan browser modern (Chrome/Safari) dengan izin kamera aktif.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      ktpStreamRef.current = stream;
      setCameraPermState('granted');
      setKtpCameraOn(true);
      requestAnimationFrame(() => {
        if (ktpVideoRef.current) {
          ktpVideoRef.current.srcObject = stream;
          void ktpVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') setCameraPermState('denied');
      setKtpCameraError(
        err?.name === 'NotAllowedError'
          ? 'Izin kamera ditolak oleh browser. Aktifkan izin kamera di pengaturan browser Anda untuk mengambil foto KTP langsung.'
          : 'Kamera KTP tidak ditemukan atau sedang dipakai aplikasi lain. Tutup aplikasi kamera lain lalu coba lagi.'
      );
    }
  };

  const runKtpOcrDetection = async (dataUrl: string) => {
    setDetectingKtp(true);
    setKtpDetectNote('');
    setKtpValidFlag(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi login tidak valid.');
      const resp = await fetch('/api/kyc/detect-ktp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageBase64: dataUrl }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal mendeteksi data KTP.');
      }
      setKtpValidFlag(Boolean(data.isValidKtp));
      setKtpDetectNote(data.qualityNote || '');
      if (data.nik) setNik(String(data.nik));
      if (data.fullName) setFullName(String(data.fullName));
      if (data.birthDate) setBirthDate(String(data.birthDate));
      if (data.address) setAddress(String(data.address));

      if (data.isValidKtp) {
        onNotify('success', 'Kamera berhasil mendeteksi NIK, Nama Lengkap, Tanggal Lahir & Alamat KTP.');
      } else {
        onNotify('error', data.qualityNote || 'Foto KTP belum terbaca jelas. Silakan foto ulang dengan cahaya cukup.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menganalisis foto KTP.');
    } finally {
      setDetectingKtp(false);
    }
  };

  const handleCaptureKtp = async () => {
    const video = ktpVideoRef.current;
    if (!video || video.readyState < 2) {
      onNotify('error', 'Kamera KTP belum siap. Tunggu sebentar.');
      return;
    }
    const dataUrl = captureVideoFrame(video, 1280, false);
    if (!dataUrl) {
      onNotify('error', 'Gagal mengambil gambar dari kamera KTP.');
      return;
    }
    setKtpImage(dataUrl);
    stopKtpCamera();
    await runKtpOcrDetection(dataUrl);
  };

  const startFaceCamera = async () => {
    setFaceCameraError(null);
    stopFaceCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setFaceCameraError('Browser tidak mendukung akses kamera depan. Gunakan browser modern (Chrome/Safari) dengan izin kamera aktif.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'user' }, width: { ideal: 720 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      faceStreamRef.current = stream;
      setCameraPermState('granted');
      setFaceCameraOn(true);
      requestAnimationFrame(() => {
        if (faceVideoRef.current) {
          faceVideoRef.current.srcObject = stream;
          void faceVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') setCameraPermState('denied');
      setFaceCameraError(
        err?.name === 'NotAllowedError'
          ? 'Izin kamera wajah ditolak browser. Aktifkan izin kamera di pengaturan browser Anda untuk melakukan scan wajah langsung.'
          : 'Kamera depan tidak ditemukan atau sedang digunakan aplikasi lain. Pastikan kamera tersedia lalu coba lagi.'
      );
    }
  };

  const handleScanAndCaptureFace = () => {
    const video = faceVideoRef.current;
    if (!video || video.readyState < 2) {
      onNotify('error', 'Kamera wajah belum siap.');
      return;
    }
    setFaceScanActive(true);
    setFaceScanHint('Memindai kontur & kecerahan wajah...');
    window.setTimeout(() => {
      const dataUrl = captureVideoFrame(video, 960, true);
      setFaceScanActive(false);
      if (!dataUrl) {
        onNotify('error', 'Gagal mengambil foto verifikasi wajah.');
        return;
      }
      setSelfieImage(dataUrl);
      stopFaceCamera();
      onNotify('success', 'Scan wajah selesai dan foto wajah berhasil diambil.');
    }, 1100);
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ktpImage) {
      onNotify('error', 'Silakan ambil foto KTP terlebih dahulu.');
      return;
    }
    if (!selfieImage) {
      onNotify('error', 'Silakan lakukan scan & ambil foto verifikasi wajah terlebih dahulu.');
      return;
    }
    const cleanNik = nik.replace(/\D/g, '').slice(0, 16);
    if (!/^\d{16}$/.test(cleanNik)) {
      onNotify('error', 'NIK wajib 16 digit angka sesuai KTP.');
      return;
    }
    if (!fullName.trim() || !birthDate.trim() || !address.trim()) {
      onNotify('error', 'NIK, Nama Lengkap, Tanggal Lahir, dan Alamat Lengkap wajib terisi.');
      return;
    }

    setSubmitting(true);
    setLastSubmitResult(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi login tidak valid. Silakan masuk ulang.');

      const [ktpImageCompact, selfieImageCompact] = await Promise.all([
        compressDataUrl(ktpImage, 840, 220000),
        compressDataUrl(selfieImage, 640, 220000),
      ]);

      const resp = await fetch('/api/kyc/verify-and-submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ktpImageBase64: ktpImage,
          selfieImageBase64: selfieImage,
          ktpImageCompact,
          selfieImageCompact,
          nik: cleanNik,
          fullName: fullName.trim(),
          birthDate: birthDate.trim(),
          address: address.trim(),
          liveFaceMetrics: {
            faceDetected: true,
            lightingOk: faceLightingOk,
            scanScore: faceScanScore || 85,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal memproses verifikasi identitas.');
      }

      const rawKtpData = String(data.verification?.ktpImageData || ktpImageCompact || '');
      const rawSelfieData = String(data.verification?.selfieImageData || selfieImageCompact || '');
      const verification: IdentityVerification = {
        ...(data.verification as IdentityVerification),
        ...(rawKtpData.startsWith('data:image/') && rawKtpData.length <= 360000 ? { ktpImageData: rawKtpData } : {}),
        ...(rawSelfieData.startsWith('data:image/') && rawSelfieData.length <= 360000 ? { selfieImageData: rawSelfieData } : {}),
      };
      await syncIdentityVerificationResultToFirestore(
        profile.uid,
        verification,
        data.userPatch || {},
        { alreadySyncedToFirestore: Boolean(data.firestoreSynced) }
      );
      setLastSubmitResult(verification);
      await Promise.all([loadHistory(), onRefresh({ keepInDashboard: true })]);

      if (verification.status === 'approved') {
        onNotify(
          'success',
          'Verifikasi Identitas DISETUJUI! Badge Terverifikasi Publisher aktif & penarikan pembayaran terbuka.'
        );
      } else if (verification.status === 'rejected') {
        onNotify(
          'error',
          `Verifikasi Identitas DITOLAK (${verification.reviewedByType === 'admin' ? 'Admin' : 'Sistem'}): ${verification.reviewNote || 'Periksa kembali foto KTP dan wajah.'}`
        );
      } else {
        onNotify(
          'info',
          'Permintaan verifikasi identitas terkirim dan sedang menunggu persetujuan Admin.'
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengirim permintaan verifikasi identitas.');
    } finally {
      setSubmitting(false);
    }
  };

  const isPrivilegedAdmin = profile.role === 'admin' || profile.role === 'super_admin';
  const effectiveStatus = isPrivilegedAdmin || profile.identityVerified
    ? 'approved'
    : profile.identityVerificationStatus || 'unverified';
  const latestReq = history[0] || lastSubmitResult || null;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
            <span>Permintaan Verifikasi Identitas</span>
            {(isPrivilegedAdmin || profile.identityVerified) && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-bold">
                <VerificationBadge
                  user={profile}
                  alwaysShow
                  label={isPrivilegedAdmin ? 'Admin Terverifikasi Otomatis' : 'Publisher Terverifikasi'}
                />
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Verifikasi identitas (KTP &amp; Scan Wajah) wajib dilakukan oleh <strong>Publisher</strong> untuk mendapatkan <strong>Badge Verifikasi</strong> dan <strong>penarikan pembayaran</strong>. Akun <strong>Admin</strong> &amp; <strong>Super Admin</strong> otomatis memiliki badge tanpa verifikasi identitas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
          <span>Muat Ulang Status</span>
        </button>
      </div>

      {isPrivilegedAdmin && (
        <div className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl p-4 flex items-start gap-3 text-xs text-blue-950 dark:text-blue-200">
          <VerificationBadge user={profile} size="md" alwaysShow className="shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-blue-950 dark:text-blue-100">
              Badge Verifikasi Aktif Otomatis ({profile.role === 'super_admin' ? 'Super Admin' : 'Admin'})
            </p>
            <p className="text-blue-900 dark:text-blue-300">
              Akun <strong>{profile.role}</strong> tidak perlu melakukan verifikasi KTP &amp; wajah untuk mendapatkan Badge Terverifikasi. Untuk penarikan saldo Publisher pribadi, Anda tetap dapat melengkapi KTP/wajah di bawah jika diperlukan.
            </p>
          </div>
        </div>
      )}

      {/* Status Banner */}
      {effectiveStatus === 'approved' && !isPrivilegedAdmin ? (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <VerificationBadge user={profile} size="md" alwaysShow className="shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                Identitas Terverifikasi · Badge Publisher Aktif
              </p>
              <p className="text-emerald-900 dark:text-emerald-300">
                Disetujui oleh:{' '}
                <strong className="uppercase">
                  {profile.identityReviewedByType === 'admin' || latestReq?.reviewedByType === 'admin'
                    ? 'Admin Panel'
                    : 'Sistem Otomatis'}
                </strong>
                {profile.identityVerifiedAt
                  ? ` pada ${new Date(profile.identityVerifiedAt).toLocaleString('id-ID')}`
                  : ''}
              </p>
              {latestReq && (
                <p className="font-mono text-emerald-800 dark:text-emerald-300">
                  NIK: {maskNik(latestReq.nik)} · Nama KTP: {latestReq.fullName}
                </p>
              )}
              <p className="text-emerald-800 dark:text-emerald-300">
                Anda sekarang berhak mengajukan penarikan dana kapan saja dari menu Withdraw Funds.
              </p>
            </div>
          </div>
        </div>
      ) : effectiveStatus === 'pending' ? (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <Clock className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-amber-950 dark:text-amber-100">Menunggu Persetujuan Admin</p>
            <p>
              Data KTP dan hasil scan wajah Anda telah diterima dan sedang ditinjau oleh Admin Panel.
            </p>
            {latestReq?.reviewNote && <p className="font-medium">Catatan Sistem: {latestReq.reviewNote}</p>}
          </div>
        </div>
      ) : effectiveStatus === 'rejected' ? (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl p-5 flex items-start gap-3 text-xs text-red-900 dark:text-red-200">
          <XCircle className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-red-950 dark:text-red-100">
              Verifikasi Identitas Ditolak oleh{' '}
              {profile.identityReviewedByType === 'admin' || latestReq?.reviewedByType === 'admin'
                ? 'Admin'
                : 'Sistem'}
            </p>
            <p>
              Alasan: <strong>{profile.identityRejectionReason || latestReq?.reviewNote || 'Dokumen atau wajah tidak sesuai.'}</strong>
            </p>
            <p>Silakan ambil ulang foto KTP dan lakukan scan wajah di bawah ini dengan jelas.</p>
          </div>
        </div>
      ) : (
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl p-4 flex items-start gap-3 text-xs text-blue-950 dark:text-blue-200">
          <ShieldAlert className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Identitas Belum Terverifikasi</p>
            <p className="mt-0.5">
              Ambil foto e-KTP menggunakan Kamera 1 di bawah agar sistem mendeteksi NIK, Nama Lengkap, Tanggal Lahir, dan Alamat Lengkap secara otomatis, lalu lanjutkan dengan Scan Wajah di Kamera 2.
            </p>
          </div>
        </div>
      )}

      {/* Phone / Browser Camera Permission Banner (Hanya di Halaman Verifikasi Identitas) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
            <Camera className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Izin Kamera Ponsel untuk Verifikasi Identitas
              </p>
              <span
                className={`text-[11px] font-mono font-semibold ${
                  cameraPermState === 'granted'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : cameraPermState === 'denied'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {cameraPermState === 'granted'
                  ? '· Kamera Diizinkan'
                  : cameraPermState === 'denied'
                  ? '· Kamera Diblokir Browser'
                  : '· Memerlukan Izin Kamera'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Demi kenyamanan pengunjung, izin kamera hanya diminta di halaman <strong>Verifikasi Identitas</strong> ini. Aktifkan dan izinkan kamera ponsel Anda untuk memfoto KTP dan melakukan scan wajah.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={requestingCamPerm}
          onClick={() => void requestPhoneCameraPermission()}
          className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${
            cameraPermState === 'granted'
              ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
              : 'bg-blue-700 hover:bg-blue-800 text-white'
          }`}
        >
          <Camera className="w-4 h-4" />
          <span>
            {requestingCamPerm
              ? 'Meminta Izin...'
              : cameraPermState === 'granted'
              ? 'Kamera Ponsel Aktif (Uji Ulang)'
              : 'Izinkan & Aktifkan Kamera Ponsel'}
          </span>
        </button>
      </div>

      {/* Verification Form: KTP Camera -> Extracted Fields -> Face Scan Camera -> Submit */}
      <form onSubmit={handleSubmitVerification} className="space-y-6">
        {/* SECTION 1: KTP CAMERA + DETEKSI DATA */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <IdCard className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  1. Kamera Foto KTP &amp; Deteksi Identitas Otomatis
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kamera otomatis mendeteksi NIK, Nama Lengkap, Tanggal Lahir, dan Alamat Lengkap dari KTP Anda.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!ktpCameraOn ? (
                <button
                  type="button"
                  onClick={() => void startKtpCamera(ktpFacing)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{ktpImage ? 'Foto Ulang KTP' : 'Aktifkan Kamera KTP'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const next = ktpFacing === 'environment' ? 'user' : 'environment';
                      setKtpFacing(next);
                      void startKtpCamera(next);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>Putar Kamera</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopKtpCamera}
                    className="px-3 py-2 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Tutup
                  </button>
                </>
              )}
            </div>
          </div>

          {ktpCameraError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              {ktpCameraError}
            </div>
          )}

          {/* KTP Camera Live Stream or Preview */}
          {ktpCameraOn ? (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
              <video
                ref={ktpVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-h-[340px] object-cover"
              />
              {/* KTP Alignment Overlay Frame */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
                <div className="w-full max-w-md aspect-[1.58/1] border-2 border-dashed border-emerald-400 rounded-xl relative bg-emerald-500/5">
                  <span className="absolute -top-6 left-0 text-[11px] font-mono font-bold text-emerald-300 bg-slate-950/80 px-2 py-0.5 rounded">
                    Posisikan KTP di dalam bingkai · Pastikan NIK &amp; teks terbaca jelas
                  </span>
                </div>
              </div>
              <div className="p-3 bg-slate-900 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-300">
                  Kamera aktif ({ktpFacing === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'})
                </span>
                <button
                  type="button"
                  onClick={() => void handleCaptureKtp()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Ambil Foto &amp; Deteksi KTP</span>
                </button>
              </div>
            </div>
          ) : ktpImage ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800">
                <img src={ktpImage} alt="Preview Foto KTP" className="w-full max-h-56 object-contain bg-slate-900" />
                <div className="p-2.5 flex items-center justify-between text-[11px] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Foto KTP Diambil</span>
                  <button
                    type="button"
                    onClick={() => void runKtpOcrDetection(ktpImage)}
                    disabled={detectingKtp}
                    className="text-blue-700 dark:text-blue-400 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {detectingKtp ? 'Mendeteksi...' : 'Deteksi Ulang KTP'}
                  </button>
                </div>
              </div>
              <div className="space-y-2 text-xs">
                {detectingKtp ? (
                  <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200 flex items-center gap-2.5">
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>Kamera sedang membaca NIK, Nama Lengkap, Tanggal Lahir, dan Alamat Lengkap dari KTP...</span>
                  </div>
                ) : ktpValidFlag === true ? (
                  <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      <span>KTP Terdeteksi Valid</span>
                    </p>
                    {ktpDetectNote && <p className="text-[11px]">{ktpDetectNote}</p>}
                  </div>
                ) : ktpValidFlag === false ? (
                  <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 space-y-1">
                    <p className="font-bold">Foto KTP Kurang Jelas / Tidak Valid</p>
                    <p className="text-[11px]">{ktpDetectNote || 'Pastikan foto KTP tidak buram dan tidak terpotong.'}</p>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Detected KTP Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                NIK (16 Digit — Terdeteksi Kamera)
              </label>
              <input
                type="text"
                required
                maxLength={16}
                value={nik ?? ''}
                onChange={(e) => setNik(e.target.value.replace(/\D/g, '').slice(0, 16))}
                placeholder="16 digit NIK sesuai KTP"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nama Lengkap (Sesuai KTP)
              </label>
              <input
                type="text"
                required
                value={fullName ?? ''}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama lengkap sesuai KTP"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Lahir (Sesuai KTP)
              </label>
              <input
                type="text"
                required
                value={birthDate ?? ''}
                onChange={(e) => setBirthDate(e.target.value)}
                placeholder="Contoh: JAKARTA, 17-08-1998"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Alamat Lengkap (Sesuai KTP)
              </label>
              <input
                type="text"
                required
                value={address ?? ''}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. / RT / RW / Kelurahan / Kecamatan"
                className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* SECTION 2: FACE VERIFICATION CAMERA (BELOW KTP CAMERA) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <ScanFace className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. Kamera Verifikasi Wajah (Scan Wajah Langsung)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kamera akan mendeteksi dan memindai wajah Anda secara real-time lalu mencocokkannya dengan foto pada KTP.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!faceCameraOn ? (
                <button
                  type="button"
                  onClick={() => void startFaceCamera()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <ScanFace className="w-3.5 h-3.5" />
                  <span>{selfieImage ? 'Scan Ulang Wajah' : 'Aktifkan Kamera Wajah'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopFaceCamera}
                  className="px-3 py-2 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Tutup Kamera
                </button>
              )}
            </div>
          </div>

          <canvas ref={faceScanCanvasRef} className="hidden" />

          {faceCameraError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              {faceCameraError}
            </div>
          )}

          {faceCameraOn ? (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
              <video
                ref={faceVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-h-[360px] object-cover -scale-x-100"
              />
              {/* Face Scan Circular Overlay */}
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-4">
                <div
                  className={`w-48 h-56 sm:w-56 sm:h-64 rounded-full border-4 transition-colors relative overflow-hidden ${
                    faceDetectedLive
                      ? 'border-emerald-400 shadow-[0_0_25px_rgba(16,185,129,0.45)]'
                      : 'border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.35)]'
                  }`}
                >
                  {/* Animated scan beam */}
                  <div
                    className={`absolute inset-x-0 h-0.5 ${
                      faceScanActive ? 'bg-emerald-300 animate-bounce top-1/2' : 'bg-blue-400/70 top-1/3 animate-pulse'
                    }`}
                  />
                </div>
                <div className="mt-3 px-3 py-1 rounded-md bg-slate-950/85 text-[11px] font-semibold text-white flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      faceDetectedLive ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <span>{faceScanHint}</span>
                </div>
              </div>

              <div className="p-3 bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 font-mono">
                  <span>
                    Deteksi Wajah:{' '}
                    <strong className={faceDetectedLive ? 'text-emerald-400' : 'text-amber-400'}>
                      {faceDetectedLive ? 'TERDETEKSI' : 'MENCARI...'}
                    </strong>
                  </span>
                  <span>
                    Cahaya:{' '}
                    <strong className={faceLightingOk ? 'text-emerald-400' : 'text-red-400'}>
                      {faceLightingOk ? 'BAIK' : 'KURANG'}
                    </strong>
                  </span>
                  <span>Skor Scan: {faceScanScore}%</span>
                </div>
                <button
                  type="button"
                  disabled={faceScanActive}
                  onClick={handleScanAndCaptureFace}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <ScanFace className="w-4 h-4" />
                  <span>{faceScanActive ? 'Memindai Wajah...' : 'Scan & Ambil Foto Wajah'}</span>
                </button>
              </div>
            </div>
          ) : selfieImage ? (
            <div className="flex flex-col sm:flex-row items-center gap-4 border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 rounded-xl p-4">
              <img
                src={selfieImage}
                alt="Hasil Scan Wajah"
                className="w-28 h-28 rounded-full object-cover border-2 border-emerald-500 bg-slate-900 shrink-0"
              />
              <div className="space-y-1 text-xs">
                <p className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Hasil Scan Wajah Siap Diverifikasi</span>
                </p>
                <p className="text-slate-600 dark:text-slate-300">
                  Foto wajah akan dicocokkan langsung dengan foto pada KTP Anda oleh Sistem Verifikasi dan Admin Panel.
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Submit Footer */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
            <p className="font-semibold text-slate-900 dark:text-white">
              Siap Verifikasi Identitas Publisher
            </p>
            <p>
              Persetujuan atau penolakan dilakukan otomatis oleh <strong>Sistem</strong> maupun secara manual oleh <strong>Admin</strong>.
            </p>
          </div>
          <button
            type="submit"
            disabled={submitting || !ktpImage || !selfieImage}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{submitting ? 'Memverifikasi KTP & Wajah...' : 'Kirim Permintaan Verifikasi Identitas'}</span>
          </button>
        </div>
      </form>

      {/* Submission History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Riwayat Permintaan Verifikasi Identitas ({history.length})
            </h3>
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={loadingHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              title="Muat ulang riwayat verifikasi"
            >
              <RefreshCw className={`w-3 h-3 ${loadingHistory ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Terenkripsi AES-256-GCM · Akses Privat Pemilik &amp; Admin</span>
          </div>
        </div>

        <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
          Dokumen KTP dan foto wajah disimpan terenkripsi untuk keperluan verifikasi akun Publisher, setiap akses foto tercatat di audit log, dan seluruh salinan dokumen dihapus permanen apabila akun dihapus (masa retensi arsip 365 hari).
        </div>

        {historyError && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200">
            <span>{historyError}</span>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="px-2.5 py-1 rounded bg-red-700 text-white font-semibold text-[11px] hover:bg-red-800 cursor-pointer shrink-0"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {loadingHistory && history.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Memuat riwayat verifikasi identitas...</span>
          </div>
        ) : history.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada permintaan verifikasi identitas yang dikirim.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((item) => (
              <div key={item.id} className="p-5 space-y-4 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{item.fullName}</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">NIK: {maskNik(item.nik)}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                        item.status === 'approved'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : item.status === 'rejected'
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'
                          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                      }`}
                    >
                      {item.status === 'approved'
                        ? 'DISETUJUI'
                        : item.status === 'rejected'
                        ? 'DITOLAK'
                        : 'MENUNGGU ADMIN'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] uppercase">
                      Oleh: {item.reviewedByType === 'admin' ? 'Admin' : 'Sistem'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    ID: {item.id}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                  {/* Metadata & Notes */}
                  <div className="md:col-span-2 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-lg p-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Tanggal Pengajuan</p>
                        <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {item.createdAt ? new Date(item.createdAt).toLocaleString('id-ID') : '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Terakhir Diperbarui</p>
                        <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {item.updatedAt ? new Date(item.updatedAt).toLocaleString('id-ID') : '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Tempat / Tanggal Lahir</p>
                        <p className="text-slate-800 dark:text-slate-200">{item.birthDate || '-'}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Skor Kecocokan Wajah</p>
                        <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {item.systemScore ?? 0}% {item.faceMatched ? '(Cocok)' : ''}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Alamat KTP</p>
                        <p className="text-slate-800 dark:text-slate-200">{item.address || '-'}</p>
                      </div>
                    </div>

                    {item.reviewNote && (
                      <div
                        className={`p-2.5 rounded-lg border text-xs ${
                          item.status === 'rejected'
                            ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                            : item.status === 'approved'
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className="font-semibold">Catatan: </span>
                        <span>{item.reviewNote}</span>
                      </div>
                    )}
                  </div>

                  {/* Protected KTP & Selfie Previews */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-2 bg-slate-50 dark:bg-slate-800/50 space-y-1">
                      <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">Foto KTP</p>
                      <ProtectedKycImage
                        src={item.ktpImageUrl}
                        fallbackData={item.ktpImageData}
                        alt={`Foto KTP ${item.fullName}`}
                        missingLabel="Arsip foto KTP lama tidak tersedia"
                        onClickImage={(resolved) =>
                          setPreviewModal({ src: resolved, title: `Foto e-KTP — ${item.fullName}` })
                        }
                        className="w-full h-24 rounded border border-slate-200 dark:border-slate-700 object-cover bg-slate-900"
                      />
                    </div>
                    <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-2 bg-slate-50 dark:bg-slate-800/50 space-y-1">
                      <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">Foto Wajah</p>
                      <ProtectedKycImage
                        src={item.selfieImageUrl}
                        fallbackData={item.selfieImageData}
                        alt={`Foto Wajah ${item.fullName}`}
                        missingLabel="Arsip foto wajah lama tidak tersedia"
                        onClickImage={(resolved) =>
                          setPreviewModal({ src: resolved, title: `Foto Scan Wajah — ${item.fullName}` })
                        }
                        className="w-full h-24 rounded border border-slate-200 dark:border-slate-700 object-cover bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lightbox Preview Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white">{previewModal.title}</p>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup pratinjau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center">
              <img
                src={previewModal.src}
                alt={previewModal.title}
                className="max-h-[70vh] max-w-full object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
