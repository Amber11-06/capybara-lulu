import { createRoot } from "react-dom/client";
import "../styles.css";
import { ReminderApp } from "./ReminderApp";

document.body.classList.add("reminder-window");
createRoot(document.getElementById("root")!).render(<ReminderApp />);
