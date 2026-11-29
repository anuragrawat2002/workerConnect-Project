import React from "react";
import Modal from "./Modal";
import PayPanel from "./PayPanel";

const PayModal = ({ bookingId, onClose, onPaid }) => (
  <Modal title="Complete your payment" onClose={onClose}>
    <PayPanel bookingId={bookingId} onPaid={() => { onPaid?.(); onClose(); }} />
  </Modal>
);

export default PayModal;
