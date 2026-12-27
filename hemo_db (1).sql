-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Dec 16, 2026 at 02:09 PM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `hemo_db`
--

-- --------------------------------------------------------

--
-- Table structure for table `blood_requests`
--

CREATE TABLE `blood_requests` (
  `id` int(11) NOT NULL,
  `patient_id` int(11) NOT NULL,
  `hospital_id` int(11) DEFAULT NULL,
  `blood_group` varchar(5) NOT NULL,
  `units_needed` int(11) NOT NULL,
  `priority` enum('Normal','Urgent','Emergency') DEFAULT 'Normal',
  `location_name` varchar(255) DEFAULT NULL,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `status` enum('Pending','Matched','Fulfilled','Cancelled') DEFAULT 'Pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `blood_requests`
--

INSERT INTO `blood_requests` (`id`, `patient_id`, `hospital_id`, `blood_group`, `units_needed`, `priority`, `location_name`, `latitude`, `longitude`, `notes`, `status`, `created_at`) VALUES
(1, 1, 1, 'B+', 2, 'Urgent', 'Lady Reading Hospital, Peshawar', 34.0151000, 71.5249000, 'Urgent blood requirement', 'Pending', '2026-09-28 19:28:55'),
(13, 1, 3, 'O-', 1, 'Emergency', '0', 33.9972000, 71.4785000, NULL, 'Pending', '2026-10-18 19:39:40'),
(18, 1, 3, 'O-', 1, 'Urgent', 'Northwest General Hospital, Peshawar', 33.9972000, 71.4785000, NULL, 'Pending', '2026-10-19 13:19:08'),
(19, 1, 1, 'B+', 1, 'Urgent', 'Lady Reading Hospital, Peshawar', 34.0151000, 71.5249000, NULL, 'Pending', '2026-10-19 16:09:02'),
(20, 1, 1, 'B+', 1, 'Urgent', 'Lady Reading Hospital, Peshawar', 34.0151000, 71.5249000, NULL, 'Pending', '2026-10-19 18:31:56'),
(21, 1, 1, 'B+', 1, 'Urgent', 'Lady Reading Hospital, Peshawar', 34.0151000, 71.5249000, NULL, 'Pending', '2026-10-19 18:44:17'),
(22, 1, 2, 'B+', 1, 'Urgent', 'Khyber Teaching Hospital, Peshawar', 34.0139000, 71.4858000, NULL, 'Pending', '2026-10-19 19:02:22'),
(23, 1, 3, 'O+', 1, 'Emergency', 'Northwest General Hospital, Peshawar', 33.9972000, 71.4785000, NULL, 'Pending', '2026-10-19 22:42:10'),
(24, 1, 1, 'AB-', 3, 'Emergency', 'Lady Re', 34.0151000, 71.5249000, '', 'Pending', '2026-11-18 19:26:32');

-- --------------------------------------------------------

--
-- Table structure for table `donations`
--

CREATE TABLE `donations` (
  `id` int(11) NOT NULL,
  `donor_id` int(11) NOT NULL,
  `request_id` int(11) DEFAULT NULL,
  `hospital_id` int(11) DEFAULT NULL,
  `donation_date` date DEFAULT NULL,
  `units_donated` int(11) DEFAULT 1,
  `status` enum('Scheduled','Completed','Cancelled') DEFAULT 'Scheduled',
  `notes` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `donors`
--

CREATE TABLE `donors` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `blood_group` varchar(5) NOT NULL,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `location_name` varchar(255) DEFAULT NULL,
  `available` tinyint(1) DEFAULT 1,
  `last_donation_date` date DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `donors`
--

INSERT INTO `donors` (`id`, `user_id`, `blood_group`, `latitude`, `longitude`, `location_name`, `available`, `last_donation_date`) VALUES
(1, 2, 'O+', 34.0151000, 71.5249000, 'Peshawar', 1, NULL),
(2, 3, 'B+', 34.0200000, 71.5300000, 'Peshawar', 1, NULL),
(3, 4, 'O+', 34.0050000, 71.5150000, 'Peshawar', 1, NULL),
(4, 5, 'B+', 34.0250000, 71.5400000, 'Peshawar', 0, NULL),
(6, 2, 'B+', 34.0100000, 71.5250000, 'Peshawar', 1, NULL),
(7, 9, 'O+', NULL, NULL, 'Peshawar', 1, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `donor_requests`
--

CREATE TABLE `donor_requests` (
  `id` int(11) NOT NULL,
  `donor_id` int(11) NOT NULL,
  `request_id` int(11) NOT NULL,
  `response` enum('Pending','Accepted','Rejected') DEFAULT 'Pending',
  `responded_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `hospitals`
--

CREATE TABLE `hospitals` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `hospital_name` varchar(150) NOT NULL,
  `address` varchar(255) DEFAULT NULL,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `phone` varchar(20) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `hospitals`
--

INSERT INTO `hospitals` (`id`, `user_id`, `hospital_name`, `address`, `latitude`, `longitude`, `phone`) VALUES
(1, 6, 'Lady Reading Hospital', 'Peshawar, Pakistan', 34.0151000, 71.5249000, '091-9211430'),
(2, 6, 'Khyber Teaching Hospital', 'University Road, Peshawar, Pakistan', 34.0039000, 71.5660000, NULL),
(3, 6, 'Northwest General Hospital', 'Hayatabad, Peshawar, Pakistan', 33.9930000, 71.4370000, NULL),
(10, 6, 'Khyber Teaching Hospital', 'University Road, Peshawar, Pakistan', 34.0039000, 71.5660000, NULL),
(11, 6, 'Northwest General Hospital', 'Hayatabad, Peshawar, Pakistan', 33.9930000, 71.4370000, NULL),
(12, 6, 'Khyber Teaching Hospital', 'University Road, Peshawar, Pakistan', 34.0039000, 71.5660000, NULL),
(13, 6, 'Northwest General Hospital', 'Hayatabad, Peshawar, Pakistan', 33.9930000, 71.4370000, NULL),
(14, 6, 'Khyber Teaching Hospital', 'University Road, Peshawar, Pakistan', 34.0039000, 71.5660000, NULL),
(15, 6, 'Northwest General Hospital', 'Hayatabad, Peshawar, Pakistan', 33.9930000, 71.4370000, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `notifications`
--

CREATE TABLE `notifications` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `title` varchar(200) NOT NULL,
  `message` text NOT NULL,
  `type` varchar(50) DEFAULT 'general',
  `is_read` tinyint(1) DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `notifications`
--

INSERT INTO `notifications` (`id`, `user_id`, `title`, `message`, `type`, `is_read`, `created_at`) VALUES
(1, 7, 'Welcome to HEMO!', 'Welcome to HEMO, sana! Your Patient account is ready.', 'green', 0, '2026-11-18 19:30:20');

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(11) NOT NULL,
  `name` varchar(100) NOT NULL,
  `email` varchar(150) NOT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `password` varchar(255) NOT NULL,
  `role` enum('patient','donor','hospital','admin') NOT NULL DEFAULT 'patient',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `name`, `email`, `phone`, `password`, `role`, `created_at`) VALUES
(1, 'Sara', 'sara@hemo.com', '03001234567', '$2y$10$Iv1fRnFIPhljuykxNMHxNOEbEwoOPBiHs3bkLO49fj/aK1TuQBMna', 'patient', '2026-09-28 19:24:24'),
(2, 'Ali Raza', 'ali@hemo.com', '03001112222', '123456', 'donor', '2026-09-28 19:24:24'),
(3, 'Ayesha Khan', 'ayesha@hemo.com', '03002223333', '123456', 'donor', '2026-09-28 19:24:24'),
(4, 'Usman Tariq', 'usman@hemo.com', '03003334444', '123456', 'donor', '2026-09-28 19:24:24'),
(5, 'Sana Gul', 'sana@hemo.com', '03004445555', '123456', 'donor', '2026-09-28 19:24:24'),
(6, 'HEMO Admin', 'admin@hemo.com', '03005556666', '123456', 'admin', '2026-09-28 19:24:24'),
(7, 'sana', 'sana3@hemo.com', '03319256444', '$2y$10$bULriIFQY6YI.rORBkMQ9eq5FwD1r50a0KWCl3thpkvntQlMSpgV.', 'patient', '2026-11-18 19:30:20'),
(8, 'Test Patient', 'patient@example.com', '03001234567', '$2b$12$MMuof5u84BEGNoAM7mMqgOb7tqCQL.yeMLrysPK0CJ9Lk52jokPva', 'patient', '2026-12-16 05:55:19'),
(9, 'Test Donor', 'donor@example.com', '03001234568', '$2b$12$nbF6BhQhK8q5yqBQcwlWX..EyBccV4dH5xg.kdiiM5MapnKjxVnGa', 'donor', '2026-12-16 05:59:27');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `blood_requests`
--
ALTER TABLE `blood_requests`
  ADD PRIMARY KEY (`id`),
  ADD KEY `patient_id` (`patient_id`),
  ADD KEY `hospital_id` (`hospital_id`);

--
-- Indexes for table `donations`
--
ALTER TABLE `donations`
  ADD PRIMARY KEY (`id`),
  ADD KEY `donor_id` (`donor_id`),
  ADD KEY `request_id` (`request_id`),
  ADD KEY `hospital_id` (`hospital_id`);

--
-- Indexes for table `donors`
--
ALTER TABLE `donors`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`);

--
-- Indexes for table `donor_requests`
--
ALTER TABLE `donor_requests`
  ADD PRIMARY KEY (`id`),
  ADD KEY `donor_id` (`donor_id`),
  ADD KEY `request_id` (`request_id`);

--
-- Indexes for table `hospitals`
--
ALTER TABLE `hospitals`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`);

--
-- Indexes for table `notifications`
--
ALTER TABLE `notifications`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `email` (`email`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `blood_requests`
--
ALTER TABLE `blood_requests`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=25;

--
-- AUTO_INCREMENT for table `donations`
--
ALTER TABLE `donations`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `donors`
--
ALTER TABLE `donors`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT for table `donor_requests`
--
ALTER TABLE `donor_requests`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `hospitals`
--
ALTER TABLE `hospitals`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=16;

--
-- AUTO_INCREMENT for table `notifications`
--
ALTER TABLE `notifications`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=10;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `blood_requests`
--
ALTER TABLE `blood_requests`
  ADD CONSTRAINT `blood_requests_ibfk_1` FOREIGN KEY (`patient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `blood_requests_ibfk_2` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `donations`
--
ALTER TABLE `donations`
  ADD CONSTRAINT `donations_ibfk_1` FOREIGN KEY (`donor_id`) REFERENCES `donors` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `donations_ibfk_2` FOREIGN KEY (`request_id`) REFERENCES `blood_requests` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `donations_ibfk_3` FOREIGN KEY (`hospital_id`) REFERENCES `hospitals` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `donors`
--
ALTER TABLE `donors`
  ADD CONSTRAINT `donors_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `donor_requests`
--
ALTER TABLE `donor_requests`
  ADD CONSTRAINT `donor_requests_ibfk_1` FOREIGN KEY (`donor_id`) REFERENCES `donors` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `donor_requests_ibfk_2` FOREIGN KEY (`request_id`) REFERENCES `blood_requests` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `hospitals`
--
ALTER TABLE `hospitals`
  ADD CONSTRAINT `hospitals_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `notifications`
--
ALTER TABLE `notifications`
  ADD CONSTRAINT `notifications_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
