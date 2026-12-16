package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.WhatsAppPlatformConfig;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WhatsAppPlatformConfigRepository
    extends JpaRepository<WhatsAppPlatformConfig, Integer> {}
