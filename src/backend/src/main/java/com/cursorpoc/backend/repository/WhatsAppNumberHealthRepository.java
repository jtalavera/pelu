package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.WhatsAppNumberHealth;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WhatsAppNumberHealthRepository
    extends JpaRepository<WhatsAppNumberHealth, Integer> {}
