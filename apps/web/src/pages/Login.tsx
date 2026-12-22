// Man dang nhap (A01): bo cuc chia doi - ho tro dang nhap Can bo (Email + Mat khau) va Sinh vien (MSSV + AccessCode / vao cong tuyen duong)
import { FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError, login } from '../api';
import { useAuth } from '../auth';
import { LogoTrio } from '../components/Brand';
import { lookupHonorApplications, PublicError } from '../publicApi';

export function Login() {
  const { user, loading, setUser } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<'staff' | 'student'>('staff');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [mssv, setMssv] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user && mode === 'staff') return <Navigate to="/tong-quan" replace />;

  function switchMode(next: 'staff' | 'student') {
    setMode(next);
    setError('');
  }

  async function submitStaff(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setUser(await login(email, password));
      nav('/tong-quan', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  async function submitStudent(e: FormEvent) {
    e.preventDefault();
    const cleanMssv = mssv.trim().toUpperCase();
    const cleanCode = accessCode.trim().toUpperCase();
    setBusy(true);
    setError('');
    try {
      await lookupHonorApplications(cleanMssv, cleanCode);
      nav('/nop-ho-so-tuyen-duong', {
        replace: true,
        state: { tab: 'lookup', auth: { mssv: cleanMssv, accessCode: cleanCode } },
      });
    } catch (err) {
      setError(err instanceof PublicError ? err.message : 'Không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-split">
      <section className="login-art">
        <div className="login-brand">
          <LogoTrio size={56} />
          <div>
            <b>TRƯỜNG CAO ĐẲNG CÔNG NGHỆ THỦ ĐỨC</b>
            <span>TDC – Luôn đổi mới để phát triển</span>
          </div>
        </div>
        <div className="login-slogan">
          <div className="kicker">ĐOÀN THANH NIÊN – HỘI SINH VIÊN</div>
          <div className="kicker">TUỔI TRẺ TRƯỜNG CAO ĐẲNG CÔNG NGHỆ THỦ ĐỨC</div>
          <h2>Sức trẻ tiên phong.<br />Khát vọng vươn mình.</h2>
          <p>Tiên phong đổi mới – Bản lĩnh hành động – Đồng hành phát triển.</p>
        </div>
        <div className="login-values">ĐOÀN KẾT • SÁNG TẠO • CỐNG HIẾN • TRƯỞNG THÀNH</div>
      </section>
      <section className="login-form-side">
        <div className="login-form">
          <h1>Đăng nhập</h1>
          <div className="seg pub-tabs" role="tablist" aria-label="Loại tài khoản đăng nhập" style={{ marginTop: 12 }}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'staff'}
              className={mode === 'staff' ? 'on' : ''}
              onClick={() => switchMode('staff')}
            >
              Cán bộ
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'student'}
              className={mode === 'student' ? 'on' : ''}
              onClick={() => switchMode('student')}
            >
              Sinh viên
            </button>
          </div>

          {error && <div className="error" role="alert">{error}</div>}

          {mode === 'staff' ? (
            <form onSubmit={submitStaff}>
              <p className="sub">Dành cho cán bộ Đoàn – Hội trường và các khoa.</p>
              <label className="field">
                <span>Email</span>
                <input type="email" autoComplete="username" required placeholder="ten.canbo@tdc.edu.vn" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="field">
                <span>Mật khẩu</span>
                <div className="pw">
                  <input type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" className="link" onClick={() => setShow((s) => !s)} aria-pressed={show}>{show ? 'Ẩn' : 'Hiện'}</button>
                </div>
              </label>
              <button className="btn primary" style={{ width: '100%', padding: '12px 16px' }} disabled={busy}>
                {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </button>
              <p className="login-note">
                Tài khoản bị tạm khóa 15 phút sau 5 lần nhập sai. Tài khoản do Đoàn trường hoặc khoa cấp, không tự đăng ký.
                Quên mật khẩu: liên hệ quản trị Đoàn trường.
              </p>
            </form>
          ) : (
            <form onSubmit={submitStudent}>
              <p className="sub">Dành cho sinh viên vào cổng nộp và tra cứu hồ sơ tuyên dương.</p>
              <label className="field">
                <span>Mã số sinh viên (MSSV)</span>
                <input
                  className="mono"
                  required
                  maxLength={20}
                  placeholder="Ví dụ: 24211TM1152"
                  value={mssv}
                  onChange={(e) => setMssv(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Mã truy cập (8 ký tự)</span>
                <input
                  className="mono"
                  required
                  maxLength={8}
                  placeholder="Nhập mã 8 ký tự"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                />
              </label>
              <button className="btn primary" style={{ width: '100%', padding: '12px 16px' }} disabled={busy}>
                {busy ? 'Đang kiểm tra…' : 'Đăng nhập sinh viên'}
              </button>
              <Link
                to="/nop-ho-so-tuyen-duong"
                className="btn"
                style={{ display: 'block', textAlign: 'center', width: '100%', padding: '11px 16px', marginTop: 10, textDecoration: 'none' }}
              >
                Chưa có mã? Nộp hồ sơ tuyên dương lần đầu
              </Link>
              <p className="login-note">
                Mã truy cập 8 ký tự được cấp tự động ở lần nộp hồ sơ đầu tiên. Nếu quên mã, vui lòng liên hệ Đoàn trường hoặc Văn phòng Đoàn Khoa để xác minh và cấp lại.
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
