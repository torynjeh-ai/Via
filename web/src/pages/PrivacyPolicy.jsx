import { Link } from 'react-router-dom';
import styles from './Legal.module.css';

const LAST_UPDATED = 'June 2025';

export default function PrivacyPolicy() {
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <Link to="/" className={styles.back}>← Back</Link>
        <h1>Privacy Policy</h1>
        <p>Last updated: {LAST_UPDATED}</p>
      </div>

      <div className={styles.section}>
        <h2>1. Who We Are</h2>
        <p>Via ("we", "us", "our") is a digital savings platform incorporated in Cameroon. We operate the Via web application and mobile application (collectively, the "Platform"). For questions about this policy, contact us at <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a>.</p>
      </div>

      <div className={styles.section}>
        <h2>2. Information We Collect</h2>
        <p>We collect the following categories of information when you use Via:</p>
        <ul>
          <li><strong>Account information:</strong> Your name, phone number, and password when you register</li>
          <li><strong>Identity verification:</strong> A photo of your government-issued ID (passport or national ID) and a selfie, used solely for identity verification</li>
          <li><strong>Financial information:</strong> Transaction records, wallet balances, contribution history, and payment method details (phone numbers for mobile money)</li>
          <li><strong>Location data:</strong> Your approximate location (city and country) if you grant permission, used for regional group visibility and security</li>
          <li><strong>Device information:</strong> Device token for push notifications, browser type, and IP address for security purposes</li>
          <li><strong>Usage data:</strong> How you interact with the Platform, including pages visited and features used</li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>3. How We Use Your Information</h2>
        <p>We use your information to:</p>
        <ul>
          <li>Create and manage your account</li>
          <li>Verify your identity before you can participate in savings groups</li>
          <li>Process payments, contributions, and payouts</li>
          <li>Send you notifications about group activity, contributions, and payouts</li>
          <li>Enforce group rules including late penalties</li>
          <li>Detect and prevent fraud and unauthorised access</li>
          <li>Comply with applicable laws and regulations</li>
          <li>Improve the Platform based on usage patterns</li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>4. How We Share Your Information</h2>
        <p>We do not sell your personal information. We share information only in the following circumstances:</p>
        <ul>
          <li><strong>Within your groups:</strong> Your name and phone number are visible to other approved members of groups you belong to. Non-members cannot see your personal details</li>
          <li><strong>Payment processors:</strong> We share necessary information with Fapshi and mobile money operators (MTN, Orange) to process your transactions</li>
          <li><strong>Identity verification:</strong> Your ID document and selfie are processed by our face verification service and are not shared with third parties</li>
          <li><strong>Legal requirements:</strong> We may disclose information if required by law, court order, or to protect the rights and safety of our users</li>
          <li><strong>Service providers:</strong> We use Twilio (SMS), Firebase (notifications), and Railway (hosting) who process data on our behalf under strict confidentiality agreements</li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>5. Identity Documents</h2>
        <p>We take the security of your identity documents seriously. ID photos and selfies are used only for verification purposes. They are processed by our face comparison system and stored encrypted. They are never shared with other users or third parties, and are not used for any purpose other than confirming your identity on Via.</p>
      </div>

      <div className={styles.section}>
        <h2>6. Data Security</h2>
        <p>We implement industry-standard security measures including:</p>
        <ul>
          <li>HTTPS encryption for all data in transit</li>
          <li>Bcrypt hashing for passwords (never stored in plain text)</li>
          <li>JWT authentication with limited expiry</li>
          <li>Rate limiting to prevent brute-force attacks</li>
          <li>Row-level database locking to prevent financial data corruption</li>
        </ul>
        <p>No system is completely secure. If you believe your account has been compromised, contact us immediately at <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a>.</p>
      </div>

      <div className={styles.section}>
        <h2>7. Data Retention</h2>
        <p>We retain your account information for as long as your account is active. Transaction records are retained for at least 7 years for financial compliance purposes. Identity documents are retained for the duration of your account. You may request deletion of your account and associated data by contacting us, subject to legal retention requirements.</p>
      </div>

      <div className={styles.section}>
        <h2>8. Your Rights</h2>
        <p>You have the right to:</p>
        <ul>
          <li>Access the personal information we hold about you</li>
          <li>Request correction of inaccurate information</li>
          <li>Request deletion of your account and data (subject to legal obligations)</li>
          <li>Withdraw consent for location sharing at any time through your browser settings</li>
          <li>Withdraw consent for push notifications through your device settings</li>
        </ul>
        <p>To exercise these rights, contact us at <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a>.</p>
      </div>

      <div className={styles.section}>
        <h2>9. Children</h2>
        <p>Via is intended for users aged 18 and over. We do not knowingly collect personal information from anyone under 18. If you believe a minor has created an account, please contact us and we will promptly remove it.</p>
      </div>

      <div className={styles.section}>
        <h2>10. Changes to This Policy</h2>
        <p>We may update this policy from time to time. We will notify you of significant changes through the Platform or by email. Continued use of Via after changes constitutes acceptance of the updated policy.</p>
      </div>

      <div className={styles.section}>
        <h2>11. Contact</h2>
        <p>For any privacy-related questions or requests, contact Via at: <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a></p>
      </div>
    </div>
  );
}
