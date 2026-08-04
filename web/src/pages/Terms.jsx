import { Link } from 'react-router-dom';
import styles from './Legal.module.css';

const LAST_UPDATED = 'June 2025';

export default function Terms() {
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <Link to="/" className={styles.back}>← Back</Link>
        <h1>Terms of Service</h1>
        <p>Last updated: {LAST_UPDATED}</p>
      </div>

      <div className={styles.section}>
        <h2>1. Acceptance of Terms</h2>
        <p>By creating an account on Via or using the Via platform (the "Platform"), you agree to be bound by these Terms of Service ("Terms"). If you do not agree, do not use Via. These Terms apply to all users of the Platform, including group administrators and members.</p>
      </div>

      <div className={styles.section}>
        <h2>2. Eligibility</h2>
        <p>You must be at least 18 years old to use Via. By registering, you confirm that you meet this age requirement and that the information you provide is accurate and truthful. Via reserves the right to suspend or terminate accounts found to belong to minors.</p>
      </div>

      <div className={styles.section}>
        <h2>3. Account Registration and Verification</h2>
        <p>To participate in savings groups, you must complete identity verification by providing a valid government-issued ID and a selfie. This is a one-time process. You are responsible for maintaining the security of your account credentials. You must notify us immediately at <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a> if you suspect unauthorised access to your account.</p>
      </div>

      <div className={styles.section}>
        <h2>4. Rotating Savings Groups</h2>
        <h3>4.1 Member Commitments</h3>
        <p>When you join a savings group on Via, you commit to contributing the agreed amount every cycle (weekly, biweekly, or monthly) for the full duration of that circle. You acknowledge that:</p>
        <ul>
          <li>You cannot leave a group mid-circle once it has started</li>
          <li>Missing or late contributions may result in penalty fees set by the group admin</li>
          <li>Penalties are distributed to other group members, not to Via</li>
          <li>You may only exit a group during the re-forming phase after a complete circle</li>
        </ul>

        <h3>4.2 Group Admins</h3>
        <p>Group administrators accept additional responsibilities:</p>
        <ul>
          <li>Approving members: By approving a member, you vouch for their trustworthiness. Via is not responsible for the conduct of members you approve</li>
          <li>Inviting members: By inviting someone, you accept responsibility for informing them of the group rules</li>
          <li>Setting rules: Admins set contribution amounts, cycles, and penalty rules before the group starts. These are locked once the group is active</li>
        </ul>

        <h3>4.3 Payouts</h3>
        <p>Payouts are determined by a trust-score-weighted queue generated automatically when a group starts. Via does not guarantee any specific position in the queue. Payouts are processed automatically when all members have contributed for that cycle.</p>
      </div>

      <div className={styles.section}>
        <h2>5. Trust Coin (TC) Wallet</h2>
        <p>Via provides an in-app digital currency called Trust Coin (TC). 1 TC is equivalent to 10,000 XAF at a fixed rate. Trust Coins can be obtained by topping up your wallet using MTN Mobile Money or Orange Money. Trust Coins are not real currency and have no value outside of the Via Platform. Via reserves the right to adjust the TC exchange rate with reasonable notice to users.</p>
        <p>You are responsible for ensuring your wallet has sufficient balance to meet your group contribution obligations. If your balance is insufficient, contributions will fail and late penalties may apply.</p>
      </div>

      <div className={styles.section}>
        <h2>6. Payments and Withdrawals</h2>
        <p>Via uses Fapshi to process MTN Mobile Money and Orange Money payments. By using these services, you also agree to the terms of the respective payment providers. Withdrawals are processed within 24 hours of request. Via charges a 2% fee for early withdrawal from personal savings goals. Via does not charge fees on group payouts.</p>
      </div>

      <div className={styles.section}>
        <h2>7. Prohibited Conduct</h2>
        <p>You agree not to:</p>
        <ul>
          <li>Create multiple accounts or fake identities</li>
          <li>Use Via for money laundering, fraud, or any illegal activity</li>
          <li>Attempt to manipulate payout queues or contribution records</li>
          <li>Share your account credentials with anyone</li>
          <li>Use Via if you are under 18 years of age</li>
          <li>Harass, threaten, or abuse other users through the group chat feature</li>
          <li>Attempt to reverse-engineer, hack, or interfere with the Platform</li>
        </ul>
        <p>Violations may result in immediate account suspension and, where applicable, legal action.</p>
      </div>

      <div className={styles.section}>
        <h2>8. Limitation of Liability</h2>
        <p>Via facilitates savings groups but is not a bank or a licensed financial institution. Via does not guarantee that group members will fulfil their obligations. If a member defaults on contributions or forfeits membership, Via is not liable for any resulting financial loss to other members.</p>
        <p>In the event of technical failures, payment processing errors, or circumstances beyond our control, Via's liability is limited to the value of transactions directly affected by the error. Via is not liable for any indirect, consequential, or punitive damages.</p>
      </div>

      <div className={styles.section}>
        <h2>9. Dispute Resolution</h2>
        <p>Disputes between group members are the responsibility of the group admin and members. Via may assist in resolving disputes involving platform errors or technical issues. Contact us at <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a> with evidence of any dispute. Via's decision on platform-related disputes is final.</p>
        <p>For member removal requests due to exceptional circumstances (such as death or incapacitation), contact Via with supporting documentation. These cases are reviewed individually.</p>
      </div>

      <div className={styles.section}>
        <h2>10. Termination</h2>
        <p>Via reserves the right to suspend or terminate your account if you violate these Terms, engage in fraudulent activity, or if required by law. You may request account deletion at any time by contacting us. Termination does not release you from obligations to active savings groups.</p>
      </div>

      <div className={styles.section}>
        <h2>11. Changes to Terms</h2>
        <p>We may update these Terms from time to time. Significant changes will be communicated through the Platform. Continued use after changes constitutes acceptance of the new Terms.</p>
      </div>

      <div className={styles.section}>
        <h2>12. Governing Law</h2>
        <p>These Terms are governed by the laws of Cameroon. Any disputes shall be subject to the jurisdiction of the courts of Cameroon.</p>
      </div>

      <div className={styles.section}>
        <h2>13. Contact</h2>
        <p>For questions about these Terms, contact Via at: <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a></p>
      </div>
    </div>
  );
}
